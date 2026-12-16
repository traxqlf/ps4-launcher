import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Ps4ErrorNotification } from "./Ps4ErrorNotification";

describe("Ps4ErrorNotification", () => {
  it("n'affiche rien sans erreur", () => {
    const { container } = render(
      <Ps4ErrorNotification error={null} localError={null} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("affiche l'erreur globale avec le titre et l'icône", () => {
    const { container } = render(
      <Ps4ErrorNotification error="Jeu introuvable" localError={null} />,
    );
    const alert = screen.getByRole("alert");
    expect(alert).toHaveClass("ps4-notification");
    expect(screen.getByText("Erreur")).toHaveClass("ps4-notification-title");
    expect(screen.getByText("Jeu introuvable")).toHaveClass(
      "ps4-notification-detail",
    );
    const icon = container.querySelector(".ps4-notification-icon");
    expect(icon).toHaveTextContent("!");
    expect(icon).toHaveAttribute("aria-hidden", "true");
  });

  it("affiche l'erreur locale quand l'erreur globale est absente", () => {
    render(
      <Ps4ErrorNotification
        error={null}
        localError="Trophées indisponibles"
      />,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Erreur")).toBeInTheDocument();
    expect(screen.getByText("Trophées indisponibles")).toBeInTheDocument();
  });

  it("donne la priorité à l'erreur locale sur l'erreur globale", () => {
    render(
      <Ps4ErrorNotification
        error="Erreur globale"
        localError="Erreur locale"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Erreur locale");
    expect(screen.queryByText("Erreur globale")).not.toBeInTheDocument();
  });

  it("garde l'alerte si l'erreur locale est vide mais l'erreur globale existe", () => {
    const { container } = render(
      <Ps4ErrorNotification error="Erreur globale" localError="" />,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Erreur")).toBeInTheDocument();
    expect(
      container.querySelector(".ps4-notification-detail"),
    ).toBeEmptyDOMElement();
    expect(screen.queryByText("Erreur globale")).not.toBeInTheDocument();
  });
});
