import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Param = {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
};

function createParam(value = 0): Param {
  return {
    value,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}

class FakeAudio {
  static instances: FakeAudio[] = [];
  src: string;
  loop = false;
  preload = "";
  volume = 1;
  muted = false;
  paused = true;
  currentTime = 0;
  play = vi.fn(() => {
    this.paused = false;
    return Promise.resolve();
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
  addEventListener = vi.fn();
  constructor(src = "") {
    this.src = src;
    FakeAudio.instances.push(this);
  }
}

type FakeSource = {
  buffer: unknown;
  loop: boolean;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
};

function createFakeAudioContext() {
  const sources: FakeSource[] = [];
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn() });
  const ctx = {
    currentTime: 0,
    state: "running" as AudioContextState,
    destination: {},
    resume: vi.fn(() => {
      ctx.state = "running";
      return Promise.resolve();
    }),
    suspend: vi.fn(() => {
      ctx.state = "suspended";
      return Promise.resolve();
    }),
    createGain: vi.fn(() => ({ ...node(), gain: createParam(1) })),
    createBiquadFilter: vi.fn(() => ({
      ...node(),
      type: "lowpass",
      frequency: createParam(350),
      Q: createParam(1),
      gain: createParam(0),
    })),
    createDynamicsCompressor: vi.fn(() => ({
      ...node(),
      threshold: createParam(-24),
      knee: createParam(30),
      ratio: createParam(12),
      attack: createParam(0.003),
      release: createParam(0.25),
    })),
    createBufferSource: vi.fn(() => {
      const source: FakeSource = {
        buffer: null,
        loop: false,
        onended: null,
        ...node(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      sources.push(source);
      return source;
    }),
    decodeAudioData: vi.fn(() => Promise.resolve({ duration: 1 })),
  };
  return { ctx, sources };
}

type AudioWindow = { AudioContext?: unknown; webkitAudioContext?: unknown };

function setAudioContext(value: unknown): void {
  const target = window as unknown as AudioWindow;
  if (value === undefined) {
    delete target.AudioContext;
    delete target.webkitAudioContext;
  } else {
    target.AudioContext = value;
  }
}

async function freshModule(): Promise<typeof import("./ps4Audio")> {
  vi.resetModules();
  return import("./ps4Audio");
}

beforeEach(() => {
  FakeAudio.instances = [];
  setAudioContext(undefined);
  vi.stubGlobal("Audio", FakeAudio);
});

afterEach(() => {
  setAudioContext(undefined);
  vi.unstubAllGlobals();
});

describe("ps4Audio — silence pendant une session de jeu", () => {
  it("arrête le thème et suspend le moteur Web Audio dès le lancement", async () => {
    const mod = await freshModule();
    const { ctx, sources } = createFakeAudioContext();
    // Le moteur instancie `window.AudioContext` avec `new` : le constructeur
    // factice renvoie l'objet contexte déjà préparé.
    function FakeAudioContextConstructor() {
      return ctx;
    }
    setAudioContext(
      FakeAudioContextConstructor as unknown as typeof AudioContext,
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve({
          ok: true,
          arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
        }),
      ),
    );

    await expect(mod.playThemeMusic("/sounds/theme.mp3")).resolves.toBe(true);
    const source = sources[sources.length - 1];
    expect(source?.start).toHaveBeenCalledTimes(1);

    mod.setGameSessionRunning(true);

    expect(source?.stop).toHaveBeenCalledTimes(1);
    expect(ctx.suspend).toHaveBeenCalledTimes(1);
    await expect(mod.playThemeMusic("/sounds/theme.mp3")).resolves.toBe(false);
  });

  it("garde la musique du menu muette même si le verrou de focus se rouvre", async () => {
    const mod = await freshModule();

    mod.resumeBgm();
    await Promise.resolve();
    await Promise.resolve();
    const bgm = FakeAudio.instances[0];
    expect(bgm).toBeDefined();
    expect(bgm?.play).toHaveBeenCalledTimes(1);
    expect(bgm?.paused).toBe(false);

    mod.setGameSessionRunning(true);
    expect(bgm?.pause).toHaveBeenCalled();
    expect(bgm?.paused).toBe(true);

    // Reprise demandée pendant la partie, puis focus perdu et retrouvé : rien
    // ne doit sortir tant que le jeu tourne.
    mod.resumeBgm();
    mod.setAudioAllowed(false);
    mod.setAudioAllowed(true);
    expect(mod.isAudioAllowed()).toBe(false);
    expect(bgm?.play).toHaveBeenCalledTimes(1);

    // Fin de la partie, puis retour au premier plan : la musique revient.
    mod.setGameSessionRunning(false);
    expect(bgm?.play).toHaveBeenCalledTimes(1);
    mod.setAudioAllowed(true);
    await Promise.resolve();
    expect(mod.isAudioAllowed()).toBe(true);
    expect(bgm?.play).toHaveBeenCalledTimes(2);

    // Nettoyage des minuteurs de fondu et d'attente.
    mod.setGameSessionRunning(true);
  });
});
