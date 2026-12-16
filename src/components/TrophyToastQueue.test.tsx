import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { TrophyToastQueue } from "./TrophyToastQueue";
import type { TrophyUpdate } from "../utils/trophyBus";
import type { Trophy, TrophyReport } from "./trophyHelpers";
import { recordNotification } from "./Ps4Notification";
import { playTrophy } from "../utils/ps4Audio";

const mocks = vi.hoisted(() => {
  const listeners = new Set<(update: TrophyUpdate) => void>();
  return {
    listeners,
    onTrophyUpdateMock: vi.fn((listener: (update: TrophyUpdate) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
  };
});

vi.mock("../utils/trophyBus", () => ({
  onTrophyUpdate: mocks.onTrophyUpdateMock,
}));
vi.mock("../utils/ps4Audio", () => ({ playTrophy: vi.fn() }));
vi.mock("./Ps4Notification", () => ({ recordNotification: vi.fn() }));

let frames: Map<number, FrameRequestCallback>;
let nextFrameId = 1;

function runFrame(time = 0) {
  const batch = Array.from(frames.values());
  frames.clear();
  act(() => {
    for (const callback of batch) callback(time);
  });
}

function trophy(id: string, name: string, rank: string): Trophy {
  return {
    id,
    name,
    description: "",
    percent: 10,
    rank,
    unlocked: true,
    icon: `/trophies/${id}.png`,
  };
}

function report(newTrophies: Trophy[] = []): TrophyReport {
  return {
    appid: "123",
    progress: 50,
    unlocked: newTrophies.length,
    total: 2,
    counts: { bronze: 0, silver: 0, gold: 0, platinum: 0 },
    trophies: newTrophies,
    new_trophies: newTrophies,
    offline: false,
  };
}

function emit(update: TrophyUpdate) {
  act(() => {
    for (const listener of mocks.listeners) listener(update);
  });
}

function renderQueue(
  overrides: Partial<{
    ready: boolean;
    onTrophyReport: (update: TrophyUpdate) => void;
  }> = {},
) {
  const props = {
    ready: true,
    onTrophyReport: vi.fn(),
    ...overrides,
  };
  const view = render(<TrophyToastQueue {...props} />);
  return { ...props, ...view };
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.listeners.clear();
  mocks.onTrophyUpdateMock.mockClear();
  vi.mocked(recordNotification).mockClear();
  vi.mocked(playTrophy).mockClear();
  frames = new Map();
  nextFrameId = 1;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    const id = nextFrameId;
    nextFrameId += 1;
    frames.set(id, callback);
    return id;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames.delete(id);
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("TrophyToastQueue", () => {
  it("met les trophées en file et affiche les bandeaux un par un", () => {
    const { onTrophyReport } = renderQueue();
    const first = trophy("first", "Premier", "gold");
    const second = trophy("second", "Second", "bronze");
    const update: TrophyUpdate = { gameId: "astro", report: report([first, second]) };

    emit(update);
    expect(onTrophyReport).toHaveBeenCalledWith(update);
    expect(recordNotification).toHaveBeenCalledTimes(2);
    expect(recordNotification).toHaveBeenNthCalledWith(1, {
      icon: "trophy",
      title: "Trophée débloqué",
      subtitle: "Premier · Or",
    });
    expect(recordNotification).toHaveBeenNthCalledWith(2, {
      icon: "trophy",
      title: "Trophée débloqué",
      subtitle: "Second · Bronze",
    });
    expect(playTrophy).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Premier")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Trophée obtenu : Premier",
    );
    runFrame();
    expect(
      screen.getByText("Premier").closest('[aria-hidden="true"]'),
    ).toHaveClass("translate-x-0", "opacity-100");

    // Sortie à 4,6 s : le bandeau glisse et devient transparent.
    act(() => {
      vi.advanceTimersByTime(4600);
    });
    expect(
      screen.getByText("Premier").closest('[aria-hidden="true"]'),
    ).toHaveClass("opacity-0");

    // Retrait à 5 s, puis le deuxième trophée prend la place.
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(screen.queryByText("Premier")).not.toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(playTrophy).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Trophée obtenu : Second",
    );
    runFrame();

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText("Second")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("");
  });

  it("attend la fin du boot avant d'afficher le premier bandeau", () => {
    const { onTrophyReport, rerender } = renderQueue({ ready: false });
    emit({ gameId: "astro", report: report([trophy("first", "Premier", "gold")]) });
    expect(onTrophyReport).toHaveBeenCalled();
    expect(screen.queryByText("Premier")).not.toBeInTheDocument();
    expect(playTrophy).not.toHaveBeenCalled();

    rerender(<TrophyToastQueue ready onTrophyReport={onTrophyReport} />);
    expect(screen.getByText("Premier")).toBeInTheDocument();
    expect(playTrophy).toHaveBeenCalledTimes(1);
  });

  it("garde le trophée suivant en attente pendant le bandeau actif", () => {
    renderQueue();
    emit({
      gameId: "astro",
      report: report([trophy("first", "Premier", "gold")]),
    });
    runFrame();
    emit({
      gameId: "astro",
      report: report([trophy("second", "Second", "bronze")]),
    });
    expect(screen.getByText("Premier")).toBeInTheDocument();
    expect(screen.queryByText("Second")).not.toBeInTheDocument();
    expect(playTrophy).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByText("Premier")).not.toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(playTrophy).toHaveBeenCalledTimes(2);
  });

  it("nettoie les timers et le rAF au démontage pendant un bandeau", () => {
    const { unmount } = renderQueue();
    emit({
      gameId: "astro",
      report: report([trophy("first", "Premier", "gold")]),
    });
    runFrame();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    unmount();
    expect(vi.getTimerCount()).toBe(0);
    expect(frames.size).toBe(0);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(playTrophy).toHaveBeenCalledTimes(1);
  });

  it("met à jour le rapport sans bandeau quand aucun trophée n'est nouveau", () => {
    const { onTrophyReport } = renderQueue();
    const update: TrophyUpdate = {
      gameId: "astro",
      report: { ...report(), new_trophies: undefined },
    };
    emit(update);
    expect(onTrophyReport).toHaveBeenCalledWith(update);
    expect(recordNotification).not.toHaveBeenCalled();
    expect(playTrophy).not.toHaveBeenCalled();
    expect(screen.queryByText("Trophée obtenu !")).not.toBeInTheDocument();
  });

  it("se désabonne du bus au démontage", () => {
    const { unmount } = renderQueue();
    expect(mocks.listeners.size).toBe(1);
    unmount();
    expect(mocks.listeners.size).toBe(0);
  });
});
