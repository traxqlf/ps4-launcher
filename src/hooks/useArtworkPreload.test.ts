import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { GameArtwork } from "./useArtworkPreload";

const PERMANENT_IMAGES = [
  "/images/psstore_large.png",
  "/images/LibraryNew.png",
];

interface FakeImage {
  src: string;
  decoding: string;
  decode: ReturnType<typeof vi.fn> | undefined;
}

let images: FakeImage[] = [];
let decodeImpl: (image: FakeImage) => Promise<void> = () => Promise.resolve();
let decodeEnabled = true;
let useArtworkPreload: typeof import("./useArtworkPreload").useArtworkPreload;

class ImageStub {
  src = "";
  decoding = "";
  decode: ReturnType<typeof vi.fn> | undefined;

  constructor() {
    if (decodeEnabled) this.decode = vi.fn(() => decodeImpl(this));
    images.push(this);
  }
}

function gameImages(): FakeImage[] {
  return images.filter((image) => !PERMANENT_IMAGES.includes(image.src));
}

function artwork(
  cover: string | null | undefined,
  bg: string | null | undefined,
  splash: string | null | undefined,
): GameArtwork {
  return { cover_url: cover ?? null, bg_url: bg ?? null, splash_url: splash };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(async () => {
  vi.resetModules();
  vi.unstubAllGlobals();
  images = [];
  decodeImpl = () => Promise.resolve();
  decodeEnabled = true;
  vi.stubGlobal("Image", ImageStub);
  ({ useArtworkPreload } = await import("./useArtworkPreload"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useArtworkPreload", () => {
  it("précharge les visuels des tuiles permanentes dès le chargement", () => {
    expect(images.map((image) => image.src)).toEqual(PERMANENT_IMAGES);
    for (const image of images) {
      expect(image.decoding).toBe("async");
      expect(image.decode).toHaveBeenCalledTimes(1);
    }
  });

  it("précharge jaquette, fond et bannière de chaque jeu", () => {
    renderHook(() =>
      useArtworkPreload([
        artwork("/cover-1.png", "/bg-1.png", "/splash-1.png"),
        artwork(null, "/bg-2.png", null),
      ]),
    );
    expect(gameImages().map((image) => image.src)).toEqual([
      "/cover-1.png",
      "/bg-1.png",
      "/splash-1.png",
      "/bg-2.png",
    ]);
    for (const image of gameImages()) {
      expect(image.decode).toHaveBeenCalledTimes(1);
    }
  });

  it("ne décode qu'une fois une URL déjà présente ou inchangée", () => {
    const initial = [
      artwork("/shared.png", "/bg-1.png", null),
      artwork("/shared.png", "/bg-2.png", null),
    ];
    const { rerender } = renderHook(
      ({ games }: { games: readonly GameArtwork[] }) => useArtworkPreload(games),
      { initialProps: { games: initial } },
    );
    expect(gameImages().map((image) => image.src)).toEqual([
      "/shared.png",
      "/bg-1.png",
      "/bg-2.png",
    ]);

    rerender({
      games: [
        artwork("/shared.png", "/bg-1.png", null),
        artwork("/shared.png", "/bg-2.png", null),
      ],
    });
    expect(gameImages()).toHaveLength(3);
  });

  it("précharge uniquement les nouvelles URL au changement de liste", () => {
    const { rerender } = renderHook(
      ({ games }: { games: readonly GameArtwork[] }) => useArtworkPreload(games),
      {
        initialProps: {
          games: [artwork("/cover-1.png", "/bg-1.png", null)],
        },
      },
    );
    expect(gameImages()).toHaveLength(2);

    rerender({
      games: [
        artwork("/cover-1.png", "/bg-1.png", null),
        artwork("/cover-2.png", "/bg-2.png", "/splash-2.png"),
      ],
    });
    expect(gameImages().map((image) => image.src)).toEqual([
      "/cover-1.png",
      "/bg-1.png",
      "/cover-2.png",
      "/bg-2.png",
      "/splash-2.png",
    ]);
  });

  it("accepte une image sans méthode decode et ignore une URL indéfinie", () => {
    decodeEnabled = false;
    const game = {
      cover_url: "/no-decode.png",
      bg_url: null,
      splash_url: undefined,
    };
    renderHook(() => useArtworkPreload([game]));
    expect(gameImages().map((image) => image.src)).toEqual([
      "/no-decode.png",
    ]);
    expect(gameImages()[0].decode).toBeUndefined();
  });

  it("retente le décodage d'une image en échec au changement suivant", async () => {
    decodeImpl = (image) =>
      image.src === "/bad.png"
        ? Promise.reject(new Error("image illisible"))
        : Promise.resolve();
    const { rerender } = renderHook(
      ({ games }: { games: readonly GameArtwork[] }) => useArtworkPreload(games),
      { initialProps: { games: [artwork("/bad.png", null, null)] } },
    );
    await flush();
    expect(
      gameImages().filter((image) => image.src === "/bad.png"),
    ).toHaveLength(1);

    rerender({ games: [artwork("/good.png", "/bad.png", null)] });
    await flush();
    expect(
      gameImages().filter((image) => image.src === "/bad.png"),
    ).toHaveLength(2);
    expect(
      gameImages().filter((image) => image.src === "/good.png"),
    ).toHaveLength(1);
  });
});
