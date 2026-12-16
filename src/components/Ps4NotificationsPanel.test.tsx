import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Ps4NotificationsPanel } from "./Ps4NotificationsPanel";
import {
  getNotificationSnapshot,
  recordNotification,
  removeNotification,
} from "../utils/notificationStore";

vi.mock("../utils/ps4Audio", () => ({
  playNav: vi.fn(),
  playBack: vi.fn(),
  playConfirm: vi.fn(),
  playNotification: vi.fn(),
  isBgmMuted: () => false,
}));

beforeEach(() => {
  for (const entry of getNotificationSnapshot().entries) {
    removeNotification(entry.id);
  }
  window.localStorage.clear();
});

describe("Ps4NotificationsPanel", () => {
  it("affiche l'état vide quand l'historique est vide", () => {
    render(<Ps4NotificationsPanel open getGamepads={null} onClose={vi.fn()} />);

    expect(
      screen.getByRole("dialog", { name: "Notifications" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Historique vide")).toBeInTheDocument();
    expect(screen.getByText("Aucune notification")).toBeInTheDocument();
  });

  it("liste les notifications les plus récentes en tête", () => {
    recordNotification({ title: "Alpha", subtitle: "Or", icon: "trophy" });
    recordNotification({ title: "Beta", subtitle: "Système", icon: "info" });
    render(<Ps4NotificationsPanel open getGamepads={null} onClose={vi.fn()} />);

    expect(screen.getByText("2 notifications")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    const alpha = screen.getByText("Alpha").closest("[role='button']")!;
    expect(screen.getByText("Beta").closest("[role='button']")).not.toBe(alpha);
    // L'entrée la plus récente est la ligne active par défaut.
    expect(screen.getByText("Beta").closest("[role='button']")).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("marque toutes les notifications comme lues à l'ouverture", () => {
    recordNotification({ title: "Une" });
    recordNotification({ title: "Deux" });
    expect(getNotificationSnapshot().unread).toBe(2);

    render(<Ps4NotificationsPanel open getGamepads={null} onClose={vi.fn()} />);
    expect(getNotificationSnapshot().unread).toBe(0);
  });

  it("supprime la ligne active avec Triangle / Y puis Suppr", () => {
    recordNotification({ title: "Alpha" });
    recordNotification({ title: "Beta" });
    render(<Ps4NotificationsPanel open getGamepads={null} onClose={vi.fn()} />);

    fireEvent.keyDown(window, { key: "y" });
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 notification")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Delete" });
    expect(screen.queryByText("Alpha")).not.toBeInTheDocument();
    expect(screen.getByText("Aucune notification")).toBeInTheDocument();
    expect(getNotificationSnapshot().entries).toHaveLength(0);
  });

  it("supprime la notification active avec le bouton corbeille", () => {
    recordNotification({ title: "Alpha" });
    recordNotification({ title: "Beta" });
    render(<Ps4NotificationsPanel open getGamepads={null} onClose={vi.fn()} />);

    // Seule la ligne active expose son bouton de suppression.
    const deleteButtons = screen.getAllByRole("button", {
      name: "Supprimer la notification",
    });
    expect(deleteButtons).toHaveLength(1);
    fireEvent.click(deleteButtons[0]);
    expect(screen.queryByText("Beta")).not.toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("1 notification")).toBeInTheDocument();
  });

  it("ferme avec Rond / Échap et se retire après le fondu", async () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Ps4NotificationsPanel open getGamepads={null} onClose={onClose} />,
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <Ps4NotificationsPanel
        open={false}
        getGamepads={null}
        onClose={onClose}
      />,
    );
    // Le panneau reste monté le temps du fondu (320 ms), puis disparaît.
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });
});
