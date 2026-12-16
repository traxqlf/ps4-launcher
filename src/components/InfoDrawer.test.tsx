import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  InfoDrawer,
  type InfoDrawerHandle,
  type InfoDrawerProps,
} from "./InfoDrawer";
import type { Game } from "../types";
import type { TrophyReport } from "./TrophyModal";
import {
  playBack,
  playConfirm,
  playDialogYes,
  playNav,
  playNegative,
} from "../utils/ps4Audio";

vi.mock("../utils/ps4Audio", () => ({
  playBack: vi.fn(),
  playConfirm: vi.fn(),
  playDialogYes: vi.fn(),
  playNav: vi.fn(),
  playNegative: vi.fn(),
}));

const baseGame: Game = {
  id: "astro",
  title: "Astro Bot",
  exe_path: "C:\\Games\\Astro\\astro.exe",
  steam_appid: "123",
  cover_url: "/covers/astro.png",
  bg_url: null,
  last_played: null,
  playtime_seconds: 0,
  launch_options: "-dx11",
};

const report: TrophyReport = {
  appid: "123",
  progress: 42.5,
  unlocked: 5,
  total: 12,
  counts: { bronze: 3, silver: 2, gold: 1, platinum: 0 },
  trophies: [],
  offline: false,
};

function renderDrawer(overrides: Partial<InfoDrawerProps> = {}) {
  const props: InfoDrawerProps = {
    open: true,
    inputBlocked: false,
    game: baseGame,
    report: null,
    canOpenTrophies: true,
    busy: false,
    refreshingArtwork: false,
    permanent: false,
    confirming: false,
    deletePending: false,
    onClose: vi.fn(),
    onLaunch: vi.fn(),
    onOpenTrophies: vi.fn(),
    onOpenOptions: vi.fn(),
    onRefreshArtwork: vi.fn(),
    onTogglePin: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onCancelDelete: vi.fn(),
    ...overrides,
  };
  const view = render(<InfoDrawer {...props} />);
  return { props, ...view };
}

beforeEach(() => {
  vi.mocked(playBack).mockClear();
  vi.mocked(playConfirm).mockClear();
  vi.mocked(playDialogYes).mockClear();
  vi.mocked(playNav).mockClear();
  vi.mocked(playNegative).mockClear();
});

describe("InfoDrawer", () => {
  it("affiche le jeu, le temps de jeu, les arguments et la progression", () => {
    const { props, rerender } = renderDrawer({
      game: { ...baseGame, launch_options: " -dx11 " },
      report,
    });

    expect(screen.getByText("Astro Bot")).toBeInTheDocument();
    expect(screen.getByText(/Temps de jeu : Jamais joué/)).toBeInTheDocument();
    expect(screen.getByText("-dx11")).toBeInTheDocument();
    expect(screen.getByText("42.5 %")).toBeInTheDocument();
    expect(screen.getByText("Ouvrir la liste des trophées")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Trophées/ }),
    ).toBeEnabled();

    rerender(
      <InfoDrawer
        {...props}
        game={{ ...baseGame, playtime_seconds: 7200, launch_options: "" }}
        report={null}
        canOpenTrophies={false}
      />,
    );
    expect(screen.getByText(/Temps de jeu : 2,0 h jouées/)).toBeInTheDocument();
    expect(screen.getByText("Aucun argument personnalisé")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Actualisez les jaquettes pour détecter l'AppID Steam",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Trophées/ }),
    ).toBeDisabled();
  });

  it("déclenche les actions au clic", () => {
    const { props } = renderDrawer();

    fireEvent.click(screen.getByRole("button", { name: "Démarrer" }));
    fireEvent.click(
      screen.getByText("Ouvrir la liste des trophées").closest("button")!,
    );
    fireEvent.click(
      screen
        .getByText("Options de lancement et emplacement")
        .closest("button")!,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Actualiser les jaquettes" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Épingler en tête du ruban" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Retour" }));

    expect(props.onLaunch).toHaveBeenCalledTimes(1);
    expect(props.onOpenTrophies).toHaveBeenCalledTimes(1);
    expect(props.onOpenOptions).toHaveBeenCalledTimes(1);
    expect(props.onRefreshArtwork).toHaveBeenCalledTimes(1);
    expect(props.onTogglePin).toHaveBeenCalledTimes(1);
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("demande, confirme ou annule la suppression", () => {
    const { props, rerender } = renderDrawer();

    fireEvent.click(
      screen.getByRole("button", { name: "Supprimer du launcher" }),
    );
    expect(playNegative).toHaveBeenCalledTimes(1);
    expect(props.onRequestDelete).toHaveBeenCalledTimes(1);

    rerender(<InfoDrawer {...props} confirming />);
    expect(screen.getByText("Supprimer ?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Oui" }));
    expect(playDialogYes).toHaveBeenCalledTimes(1);
    expect(props.onConfirmDelete).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Non" }));
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
  });

  it("navigue au clavier dans la grille et valide avec Entrée ou A", () => {
    const { props } = renderDrawer();

    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onOpenTrophies).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "a" });
    expect(props.onOpenOptions).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(playConfirm).toHaveBeenCalledTimes(1);
    expect(props.onRefreshArtwork).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "a" });
    expect(props.onTogglePin).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "a" });
    expect(props.onRequestDelete).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(playNav).toHaveBeenCalled();
  });

  it("annule la suppression avec Échap puis ferme le tiroir", () => {
    const { props, rerender } = renderDrawer({
      confirming: true,
      deletePending: true,
    });

    fireEvent.keyDown(window, { key: "Escape" });
    expect(playBack).toHaveBeenCalledTimes(1);
    expect(props.onCancelDelete).toHaveBeenCalledTimes(1);
    expect(props.onClose).not.toHaveBeenCalled();

    rerender(
      <InfoDrawer {...props} confirming={false} deletePending={false} />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("ignore le clavier quand une modale bloque les entrées ou quand le tiroir est fermé", () => {
    const { props, rerender } = renderDrawer({ inputBlocked: true });

    fireEvent.keyDown(window, { key: "ArrowDown" });
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onOpenTrophies).not.toHaveBeenCalled();
    expect(props.onOpenOptions).not.toHaveBeenCalled();

    rerender(<InfoDrawer {...props} inputBlocked={false} open={false} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onOpenTrophies).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("button", { name: "Démarrer" }),
    ).not.toBeInTheDocument();
  });

  it("suit le pointeur en mode souris et obéit au contrôleur manette", () => {
    const controlRef = { current: null as InfoDrawerHandle | null };
    const { props } = renderDrawer({ controlRef });

    fireEvent.pointerMove(screen.getByRole("button", { name: "Démarrer" }));
    fireEvent.keyDown(window, { key: "Enter" });
    expect(props.onLaunch).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.resetFocus());
    act(() => controlRef.current!.step("down"));
    act(() => controlRef.current!.activate());
    expect(props.onOpenOptions).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.resetFocus());
    act(() => controlRef.current!.activate());
    expect(props.onOpenTrophies).toHaveBeenCalledTimes(1);

    act(() => controlRef.current!.resetFocus());
    act(() => controlRef.current!.step("up"));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("limite une tuile permanente à son unique action d'ouverture", () => {
    const controlRef = { current: null as InfoDrawerHandle | null };
    const { props } = renderDrawer({ permanent: true, controlRef });

    act(() => controlRef.current!.step("down"));
    act(() => controlRef.current!.activate());
    expect(props.onLaunch).toHaveBeenCalledTimes(1);
    expect(props.onOpenOptions).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole("button", { name: "Supprimer du launcher" }),
    );
    expect(playNegative).not.toHaveBeenCalled();
    expect(props.onRequestDelete).not.toHaveBeenCalled();

    act(() => controlRef.current!.step("up"));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it("désactive les actions occupées et ignore la répétition d'une validation", () => {
    const { props, rerender } = renderDrawer({
      busy: true,
      refreshingArtwork: true,
    });

    expect(screen.getByRole("button", { name: "Lancement…" })).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Actualisation…" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Lancement…" }));
    expect(props.onLaunch).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Enter", repeat: true });
    expect(props.onOpenTrophies).not.toHaveBeenCalled();

    const controlRef = { current: null as InfoDrawerHandle | null };
    rerender(
      <InfoDrawer
        {...props}
        busy={false}
        refreshingArtwork
        controlRef={controlRef}
      />,
    );
    act(() => controlRef.current!.step("down"));
    act(() => controlRef.current!.step("down"));
    act(() => controlRef.current!.activate());
    expect(props.onRefreshArtwork).not.toHaveBeenCalled();
    expect(playConfirm).not.toHaveBeenCalled();
  });

  it("remet le défilement en haut à l'ouverture et au changement de jeu", () => {
    const scrollTo = vi.spyOn(Element.prototype, "scrollTo");
    const { props, rerender } = renderDrawer();

    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    scrollTo.mockClear();

    const other = { ...baseGame, id: "autre", title: "Autre jeu" };
    rerender(<InfoDrawer {...props} game={other} />);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0 });
    expect(screen.getByText("Autre jeu")).toBeInTheDocument();
  });
});
