export type CurvePoint = [number, number];
export type Look =
  | "cool"
  | "warm"
  | "vignette"
  | "rays"
  | "motes"
  | "leaves"
  | "speed"
  | "bloom";
export interface CameraKey {
  p: number;
  fx: number;
  fy: number;
  z: number;
}
/** Photo box and caption place as frame fractions (see `@gen-story/domain` film-layout). */
export interface SceneFrame {
  photo: {
    x: number;
    y: number;
    width: number;
    height: number;
    crop?: "16:9" | "9:16" | "1:1";
  };
  caption: { x: number; y: number; size: number };
}
export interface CinematicScene {
  framing?: "contain" | "follow";
  /** Present on directions compiled since 2026-11-28; the photo fills this box. */
  frame?: SceneFrame;
  id: string;
  image: string;
  /** Dissolves from `image` to this asset between the two times (seconds); absent means none. */
  reveal?: { image: string; t0: number; t1: number };
  t0: number;
  t1: number;
  fadeIn: number;
  fadeOut: number;
  bob: number;
  camera: CameraKey[];
}
export interface Show {
  in: number;
  fadeIn: number;
  out: number | null;
  fadeOut?: number;
}
export interface Card {
  display: string;
  name?: string;
  tagline?: string;
  taglineSub?: string;
  lines?: string[];
  footer?: string;
  show: Show;
}
export interface SoundEvent {
  t: number;
  sound: SoundId;
  params: Record<string, number | string | number[] | string[]>;
  i: number;
  sustain?: boolean;
}
export type SoundId =
  | "pad"
  | "koto-pluck"
  | "footstep"
  | "wind"
  | "stream"
  | FilmSceneDirection["sounds"][number]["sound"];
export interface CinematicScore {
  seed: number;
  duration: number;
  events: SoundEvent[];
  beds: {
    name: string;
    sound: "wind" | "stream";
    params: Record<string, number>;
    curve: CurvePoint[];
    salt: number;
  }[];
  master: CurvePoint[];
  mix: {
    reverb: { seconds: number; decay: number; wet: number };
    buses: { music: number; foley: number; ambience: number; sfx: number };
  };
}
/** Authored, versioned data. All times in seconds; no executable fields or remote URLs. */
export interface CinematicDirection {
  schema: "film.cinematic-direction@1";
  projectId: string;
  chapterId: string;
  revision: number;
  title: string;
  seed: number;
  duration: number;
  reducedMotion: boolean;
  /** Output profile id; absent means the original landscape-1080p30@1. */
  profile?: string;
  layout?: "full-frame" | "paper-cards";
  transition?: "dissolve" | "card-slide";
  captionStyle?: { font: "serif" | "sans"; position: "lower" | "note" };
  assets: Record<
    string,
    { asset: string; sha256: string; widthPx: number; heightPx: number }
  >;
  scenes: CinematicScene[];
  params: Record<Look, CurvePoint[]>;
  options: {
    rays: number;
    motes: number;
    leaves: number;
    leafColors: string[];
    light: [number, number, number];
    coolWash: string;
    warmWash: string;
    grain: number;
    transitionGlow: number;
  };
  steps: { t: number; surface: string }[];
  captions: {
    t0: number;
    t1: number;
    text: string;
    sub: string;
    mid: boolean;
  }[];
  titleCard: Card | null;
  slates: { display: string; text: string; show: Show }[];
  credits: Card | null;
  score: CinematicScore;
}
import type { FilmSceneDirection } from "@gen-story/domain";
