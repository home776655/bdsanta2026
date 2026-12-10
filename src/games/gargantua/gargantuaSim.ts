import { updateDocking } from './missions/docking';
import { updateMiller } from './missions/miller';
import { setMannTurretAim, triggerMannShot, updateMann } from './missions/mann';
import { setSlingshotAim, updateSlingshot } from './missions/slingshot';

export { setMannTurretAim, triggerMannShot, setSlingshotAim };

export type MissionId = 'docking' | 'miller' | 'mann' | 'slingshot';
export type MissionLevel = 1 | 2 | 3;
export type MissionPhase = 'briefing' | 'playing' | 'winning' | 'won' | 'lost';
export type HudTone = 'cyan' | 'amber' | 'green' | 'danger' | 'neutral';
export type JoypadTone = 'amber' | 'cyan' | 'green' | 'danger';

export interface HudMetric {
  label: string;
  value: string;
  tone: HudTone;
}

export interface HudSnapshot {
  phase: MissionPhase;
  level: MissionLevel;
  levelBadge: string;
  metrics: [HudMetric, HudMetric, HudMetric];
  pillText: string;
  pillTone: HudTone;
  outcomeTitle: string;
  outcomeBody: string;
  cinematicProgress: number;
}

export interface MissionMeta {
  id: MissionId;
  shortLabel: string;
  title: string;
  line1: string;
  line2: string;
  joke: string;
  joypadMode: '4way' | '2way';
  labelA: string;
  labelB: string;
  toneA: JoypadTone;
  toneB: JoypadTone;
  winTitle: string;
  winBody: string;
  loseTitle: string;
  loseBody: string;
}

export interface DockingLevelSpec {
  level: MissionLevel;
  label: string;
  targetRpm: number;
  startRpm: number;
  rpmTol: number;
  distTol: number;
  centrifMult: number;
  lockRate: number;
  joke: string;
}

export interface MillerLevelSpec {
  level: MissionLevel;
  label: string;
  waveHeightLabel: string;
  waveHeightFactor: number;
  gravity: number;
  itemSpeedMult: number;
  progressMult: number;
  wavePushBias: number;
  joke: string;
}

export interface MannLevelSpec {
  level: MissionLevel;
  label: string;
  stormName: string;
  targetBlocks: number;
  maxConcurrent: number;
  spawnBase: number;
  spawnMin: number;
  fallSpeedBase: number;
  iceGravity: number;
  heavyMod: number;
  dualChance: number;
  joke: string;
}

export interface SlingshotHoleSpec {
  name: string;
  launchDx: number;
  launchDy: number;
  defaultAngle: number;
  defaultPower: number;
  previewSteps: number;
  /** Buoy pickup radius as a fraction of SLINGSHOT_UNIT (default 0.072). */
  hitFrac?: number;
  /** Gravity multiplier for this orbit (default 1). */
  gmScale?: number;
  buoys: ReadonlyArray<{ rx: number; ry: number; label: string }>;
  joke: string;
}

export interface SimInput {
  x: number;
  y: number;
  actionA: boolean;
  actionB: boolean;
  justPressedA: boolean;
  justPressedB: boolean;
}

export type SimEventType =
  | 'point'
  | 'hit'
  | 'fail'
  | 'shoot'
  | 'powerup'
  | 'levelUp'
  | 'win'
  | 'lockReady';

export interface SimEvent {
  type: SimEventType;
  text?: string;
  color?: string;
}

export interface Particle3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

export interface MillerItem3D {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  rx: number;
  ry: number;
  rz: number;
  vRot: number;
  kind: 'fuel' | 'debris';
}

export interface DetachedStage3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  active: boolean;
}

export interface IceBlock3D {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  hp: number;
  maxHp: number;
  rx: number;
  ry: number;
  rz: number;
  vRx: number;
  vRy: number;
  label: string;
  seed: number;
}

export interface IceShard3D {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vRx: number;
  vRy: number;
  size: number;
  life: number;
  maxLife: number;
  color: number;
}

export interface LaserBolt3D {
  x: number;
  y: number;
  z: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  vx: number;
  vy: number;
  vz: number;
  overdrive: boolean;
}

export interface SlingshotBuoy3D {
  rx: number;
  rz: number;
  collected: boolean;
  label: string;
}

export interface TrailPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface SimState {
  mission: MissionId;
  level: MissionLevel;
  phase: MissionPhase;
  time: number;
  cinematicTimer: number;
  cinematicDuration: number;
  shake: number;
  loseReasonOverride: string | null;
  nextEntityId: number;
  particles: Particle3D[];

  // M1: Docking (3D Cockpit -> Endurance)
  m1RangerRpm: number;
  m1RpmVel: number;
  m1EnduranceAngle: number;
  m1HorizonRoll: number;
  m1AlignX: number;
  m1AlignY: number;
  m1AlignVy: number;
  m1LockProgress: number;
  m1LockReadyChimed: boolean;
  m1Approach: number;
  m1GraceTimer: number;
  m1Hull: number;
  m1Invuln: number;
  m1RcsYawThrust: number;
  m1RcsPitchThrust: number;
  m1RcsBrake: boolean;

  // M2: Miller's Wave Escape (3rd-Person Ranger over Shader Ocean + 3D Wave)
  m2X: number;
  m2Y: number;
  m2Vx: number;
  m2Vy: number;
  m2Roll: number;
  m2Pitch: number;
  m2GraceTimer: number;
  m2Fuel: number;
  m2Staged: boolean;
  m2StageDrop: DetachedStage3D | null;
  m2Progress: number;
  m2EarthYears: number;
  m2Hull: number;
  m2Invuln: number;
  m2WaveDistance: number;
  m2Burning: boolean;
  m2Items: MillerItem3D[];
  m2SpawnTimer: number;

  // M3: Mann's Ice Fall (3D Dorsal Turret + Translucent Ice + Shield Dome)
  m3TurretYaw: number;
  m3TurretPitch: number;
  m3FireCooldown: number;
  m3MuzzleFlash: number;
  m3OverdriveTimer: number;
  m3OverdriveCharge: number;
  m3SkyFlash: number;
  m3ShieldHitFlash: number;
  m3Blocks: IceBlock3D[];
  m3Shards: IceShard3D[];
  m3Bolts: LaserBolt3D[];
  m3Destroyed: number;
  m3Hull: number;
  m3Invuln: number;
  m3SpawnTimer: number;
  m3LabelCursor: number;

  // M4: Black Hole Slingshot (Paczyński-Wiita 3D around Gargantua)
  m4SubState: 'aiming' | 'flying';
  m4AngleDeg: number;
  m4Power: number;
  m4ShotsUsed: number;
  m4MaxShots: number;
  m4TotalShots: number;
  m4ProbeX: number;
  m4ProbeY: number;
  m4ProbeZ: number;
  m4ProbeVx: number;
  m4ProbeVz: number;
  m4Trail: TrailPoint3D[];
  m4FlightTime: number;
  m4Buoys: SlingshotBuoy3D[];
}

export const SLINGSHOT_UNIT = 20;
export const SLINGSHOT_RS = SLINGSHOT_UNIT * 0.102;
export const SLINGSHOT_HORIZON_R = SLINGSHOT_RS * 1.03;

const SIM_SHOT_TOKEN = '__SHOTS__';

const DOCKING_LEVELS: readonly [DockingLevelSpec, DockingLevelSpec, DockingLevelSpec] = [
  {
    level: 1,
    label: 'Lv.1 · 38 RPM',
    targetRpm: 38.0,
    startRpm: 16.0,
    rpmTol: 4.2,
    distTol: 0.28,
    centrifMult: 0.72,
    lockRate: 0.78,
    joke: 'Livello 1: a 38 RPM siamo "solo" a 51.7 g — i piloti vedono già i colori al contrario, ma il collare regge!',
  },
  {
    level: 2,
    label: 'Lv.2 · 54 RPM',
    targetRpm: 54.0,
    startRpm: 20.0,
    rpmTol: 3.6,
    distTol: 0.255,
    centrifMult: 0.96,
    lockRate: 0.72,
    joke: 'Livello 2: 54 RPM superano i 104 g — la centrifuga di addestramento NASA si è arresa 95 g fa.',
  },
  {
    level: 3,
    label: 'Lv.3 · 67 RPM Endurance',
    targetRpm: 67.0,
    startRpm: 24.0,
    rpmTol: 3.1,
    distTol: 0.24,
    centrifMult: 1.16,
    lockRate: 0.68,
    joke: 'Livello 3 Finale: a 67.0 RPM su 64m di diametro i moduli esterni subiscono 160,8 g — marmellata relativistica!',
  },
];

const MILLER_LEVELS: readonly [MillerLevelSpec, MillerLevelSpec, MillerLevelSpec] = [
  {
    level: 1,
    label: 'Lv.1 · Onda 400m',
    waveHeightLabel: '400m',
    waveHeightFactor: 0.65,
    gravity: 12.2,
    itemSpeedMult: 0.88,
    progressMult: 1.15,
    wavePushBias: 1.6,
    joke: 'Livello 1: onda "modesta" da 400 metri in acqua alle caviglie — un’altra violazione idrodinamica certificata!',
  },
  {
    level: 2,
    label: 'Lv.2 · Onda 800m',
    waveHeightLabel: '800m',
    waveHeightFactor: 0.84,
    gravity: 13.8,
    itemSpeedMult: 1.02,
    progressMult: 1.0,
    wavePushBias: 0,
    joke: 'Livello 2: muro d’acqua da 800m in rimonta! Sulla Terra intanto hanno finito il sequel.',
  },
  {
    level: 3,
    label: 'Lv.3 · Onda 1.2 km',
    waveHeightLabel: '1.2 km',
    waveHeightFactor: 1.04,
    gravity: 15.2,
    itemSpeedMult: 1.18,
    progressMult: 0.9,
    wavePushBias: -1.4,
    joke: 'Livello 3 Finale: parete oceanica da 1,2 km! Un Ranger SSTO non decollerebbe mai da 1.3g senza stage vero!',
  },
];

const MANN_LEVELS: readonly [MannLevelSpec, MannLevelSpec, MannLevelSpec] = [
  {
    level: 1,
    label: 'Lv.1 · Grandine',
    stormName: 'GRANDINE',
    targetBlocks: 10,
    maxConcurrent: 3,
    spawnBase: 1.18,
    spawnMin: 0.78,
    fallSpeedBase: 3.1,
    iceGravity: 1.6,
    heavyMod: 5,
    dualChance: 0,
    joke: 'Livello 1: prime schegge di “nuvola solida” che scoprono la gravità terrestre.',
  },
  {
    level: 2,
    label: 'Lv.2 · Valanga',
    stormName: 'VALANGA',
    targetBlocks: 14,
    maxConcurrent: 4,
    spawnBase: 1.02,
    spawnMin: 0.62,
    fallSpeedBase: 3.7,
    iceGravity: 2.0,
    heavyMod: 3,
    dualChance: 0.22,
    joke: 'Livello 2: blocchi da 917 kg/m³ in aria da 1,5 kg/m³ — Archimede prepara la denuncia!',
  },
  {
    level: 3,
    label: 'Lv.3 · Tempesta di Archimede',
    stormName: 'TEMPESTA DI ARCHIMEDE',
    targetBlocks: 18,
    maxConcurrent: 5,
    spawnBase: 0.88,
    spawnMin: 0.52,
    fallSpeedBase: 4.3,
    iceGravity: 2.45,
    heavyMod: 2,
    dualChance: 0.38,
    joke: 'Livello 3 Finale: collasso totale delle nuvole solide! Nemmeno il budget IMAX le tiene sospese.',
  },
];

const SLINGSHOT_HOLES: readonly [SlingshotHoleSpec, SlingshotHoleSpec, SlingshotHoleSpec] = [
  {
    name: 'GRAVITY ASSIST 101',
    launchDx: -0.43,
    launchDy: 0.28,
    defaultAngle: 0,
    defaultPower: 60,
    hitFrac: 0.22,
    gmScale: 0.3,
    previewSteps: 145,
    buoys: [
      { rx: -0.08, ry: 0.2, label: 'B1' },
      { rx: 0.27, ry: 0.08, label: 'B2' },
      { rx: 0.54, ry: -0.06, label: 'B3' },
    ],
    joke: 'Orbita 1/3: fionda gravitazionale classica (Paczyński-Wiita) attorno all’anello fotonico di Gargantua.',
  },
  {
    name: 'ORBITA RETROGRADA',
    launchDx: -0.43,
    launchDy: -0.25,
    defaultAngle: 2,
    defaultPower: 60,
    hitFrac: 0.13,
    gmScale: 0.6,
    previewSteps: 130,
    buoys: [
      { rx: -0.05, ry: -0.18, label: 'B1' },
      { rx: 0.28, ry: -0.03, label: 'B2' },
      { rx: 0.52, ry: 0.17, label: 'B3' },
    ],
    joke: 'Orbita 2/3: ingresso inverso nel pozzo relativistico — sfiora l’orizzonte senza farti spaghettificare!',
  },
  {
    name: 'DOPPLER HAIRPIN',
    launchDx: -0.43,
    launchDy: 0.28,
    defaultAngle: -8,
    defaultPower: 60,
    hitFrac: 0.085,
    gmScale: 1,
    previewSteps: 115,
    buoys: [
      { rx: -0.14, ry: 0.25, label: 'B1' },
      { rx: 0.16, ry: 0.16, label: 'B2' },
      { rx: 0.41, ry: -0.02, label: 'B3' },
      { rx: 0.64, ry: -0.19, label: 'B4' },
    ],
    joke: 'Orbita 3/3 Finale: tornante estremo con 4 boe attorno al bordo fotonico — zero librerie 5D ammesse!',
  },
];

export const MISSIONS: readonly [MissionMeta, MissionMeta, MissionMeta, MissionMeta] = [
  {
    id: 'docking',
    shortLabel: '1·Docking',
    title: 'M1 · RANGER DOCKING',
    line1: '← → regola il roll verso il target RPM (B: STAB frena la rotazione).',
    line2: '↑ ↓ centra l’asse sul mozzo dell’Endurance; quando il Lock è verde premi A: DOCK!',
    joke: 'Tre fasi progressive (38 → 54 → 67 RPM): più sale la velocità, più il cockpit urla sotto i g!',
    joypadMode: '4way',
    labelA: 'DOCK',
    labelB: 'STAB',
    toneA: 'green',
    toneB: 'cyan',
    winTitle: 'DOCKED ✓ — It’s Necessary!',
    winBody:
      'Aggancio perfetto! Peccato che alle alte rotazioni i tuoi astronauti siano diventati marmellata relativistica prima ancora dell’organo epico.',
    loseTitle: 'COLLARE TRANCATO',
    loseBody:
      'Senza sincronia esatta la forza centrifuga scaraventa il Ranger contro la giuntura dell’Endurance.',
  },
  {
    id: 'miller',
    shortLabel: '2·Miller',
    title: 'M2 · MILLER’S WAVE ESCAPE',
    line1: 'Tieni A: BURN per salire contro 1.3g · ← → vira e prendi celle Δv (↑ ↓ quota).',
    line2: 'Sotto il 50% fuel premi B: STAGE per sganciare il 1° stadio verso l’orbita!',
    joke: 'Onda 3D da 400m a 1.2 km alle tue spalle su acqua alle ginocchia: qui serve uno stage vero!',
    joypadMode: '4way',
    labelA: 'BURN',
    labelB: 'STAGE',
    toneA: 'amber',
    toneB: 'cyan',
    winTitle: 'ORBITA ENDURANCE ✓',
    winBody:
      'Fuga riuscita con staging vero! Sulla Terra intanto sono passati decenni mentre Hollywood usava un serbatoio magico SSTO.',
    loseTitle: 'TRAVOLTO DALL’ONDA MAREALE',
    loseBody:
      'La parete d’acqua (impossibile su oceano basso senza frangere) ha raggiunto il Ranger prima dell’uscita orbitale.',
  },
  {
    id: 'mann',
    shortLabel: '3·Mann',
    title: 'M3 · MANN’S ICE FALL',
    line1: '← → ↑ ↓ (o tocca/trascina sullo schermo) orienta la torretta laser 3D.',
    line2: 'A: LASER · B: RAPID overdrive! Sublima i ghiacci prima che sfondino i 3 scudi.',
    joke: 'Le “nuvole di ghiaccio solido” (917 kg/m³) obbediscono finalmente ad Archimede e ti cascano in testa!',
    joypadMode: '4way',
    labelA: 'LASER',
    labelB: 'RAPID',
    toneA: 'cyan',
    toneB: 'amber',
    winTitle: 'ARCHIMEDE VENDICATO ✓',
    winBody:
      'Blocchi sublimati! Il ghiaccio a 917 kg/m³ non galleggia nell’aria nemmeno con il budget IMAX di Nolan.',
    loseTitle: 'SCUDI SFONDATI DAL GHIACCIO',
    loseBody:
      'Il principio di Archimede ha presentato il conto: le “nuvole solide” pesano tonnellate e non perdonano.',
  },
  {
    id: 'slingshot',
    shortLabel: '4·Slingshot',
    title: 'M4 · BLACK HOLE SLINGSHOT',
    line1: '← → Angolo, ↑ ↓ Potenza (o trascina nello spazio 3D) seguendo l’orbita prevista.',
    line2: 'A: LAUNCH lancia la sonda verso tutte le boe attorno a Gargantua (B: RESET richiama).',
    joke: 'Fionda gravitazionale reale (Paczyński-Wiita): se entri nell’orizzonte nessuna libreria 5D ti salva!',
    joypadMode: '4way',
    labelA: 'LAUNCH',
    labelB: 'RESET',
    toneA: 'amber',
    toneB: 'cyan',
    winTitle: 'FIONDA RELATIVISTICA ✓',
    winBody:
      'Traiettoria completata sfruttando la curvatura gravitazionale di Gargantua senza nemmeno un tesseract!',
    loseTitle: 'ORIZZONTE SUPERATO',
    loseBody: 'Nessuna libreria 5D trovata: solo spaghettificazione!',
  },
];

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function getDockingTargetSpec(level: MissionLevel): DockingLevelSpec {
  return DOCKING_LEVELS[level - 1] ?? DOCKING_LEVELS[0];
}

export function getMillerTargetSpec(level: MissionLevel): MillerLevelSpec {
  return MILLER_LEVELS[level - 1] ?? MILLER_LEVELS[0];
}

export function getMannTargetSpec(level: MissionLevel): MannLevelSpec {
  return MANN_LEVELS[level - 1] ?? MANN_LEVELS[0];
}

export function getHoleSpec(level: MissionLevel): SlingshotHoleSpec {
  return SLINGSHOT_HOLES[level - 1] ?? SLINGSHOT_HOLES[0];
}

export function getMissionMeta(id: MissionId): MissionMeta {
  return MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];
}

export function getLevelDescription(mission: MissionId, level: MissionLevel): {
  levelLabel: string;
  joke: string;
  winTitle: string;
  winBody: string;
} {
  const meta = getMissionMeta(mission);
  if (mission === 'docking') {
    const spec = getDockingTargetSpec(level);
    return {
      levelLabel: spec.label,
      joke: spec.joke,
      winTitle:
        level < 3
          ? `LV ${level}/3 · ${spec.targetRpm.toFixed(0)} RPM AGGANCIATO ✓`
          : meta.winTitle,
      winBody:
        level < 3
          ? `Sincronia esatta a ${spec.targetRpm.toFixed(1)} RPM! Preparati alla rampa centrifuga successiva.`
          : meta.winBody,
    };
  }
  if (mission === 'miller') {
    const spec = getMillerTargetSpec(level);
    return {
      levelLabel: spec.label,
      joke: spec.joke,
      winTitle:
        level < 3
          ? `LV ${level}/3 · ONDA ${spec.waveHeightLabel} SUPERATA ✓`
          : meta.winTitle,
      winBody:
        level < 3
          ? `Decollo orbitale completato davanti all’onda da ${spec.waveHeightLabel}! Prossima mareggiata ancora più alta.`
          : meta.winBody,
    };
  }
  if (mission === 'mann') {
    const spec = getMannTargetSpec(level);
    return {
      levelLabel: spec.label,
      joke: spec.joke,
      winTitle:
        level < 3
          ? `LV ${level}/3 · ${spec.stormName} RESPINTA ✓`
          : meta.winTitle,
      winBody:
        level < 3
          ? `Tutti i ${spec.targetBlocks} blocchi di ghiaccio sublimati! Le nuvole sopra il ghiacciaio si spaccano di nuovo.`
          : meta.winBody,
    };
  }
  const hole = getHoleSpec(level);
  return {
    levelLabel: `Lv.${level} · ${hole.name}`,
    joke: hole.joke,
    winTitle:
      level < 3
        ? `LV ${level}/3 · ${hole.name} COMPLETA ✓`
        : 'MAESTRO DELLE FIONDE ✓',
    winBody:
      level < 3
        ? `Tutte le boe dell’orbita ${level}/3 raccolte in ${SIM_SHOT_TOKEN} lanci!`
        : `Tutte e 3 le orbite relativistiche completate (lanci totali: ${SIM_SHOT_TOKEN}) senza mai toccare il tesseract!`,
  };
}

export function getSlingshotLaunchPoint(level: MissionLevel): { x: number; z: number } {
  const hole = getHoleSpec(level);
  return {
    x: hole.launchDx * SLINGSHOT_UNIT,
    z: hole.launchDy * SLINGSHOT_UNIT,
  };
}

export function evalGravityWellY(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const distFromHorizon = Math.max(0, r - SLINGSHOT_HORIZON_R);
  return -2.1 * Math.exp(-distFromHorizon / 3.4);
}

export function stepPaczynskiWiita(
  x: number,
  z: number,
  vx: number,
  vz: number,
  dt: number,
  gmScale = 1,
): { x: number; z: number; vx: number; vz: number; r: number } {
  const r = Math.max(SLINGSHOT_RS * 0.5, Math.hypot(x, z));
  const gm = SLINGSHOT_UNIT * SLINGSHOT_UNIT * SLINGSHOT_UNIT * 0.015 * gmScale;
  const denom = Math.max(SLINGSHOT_UNIT * 0.025, r - SLINGSHOT_RS);
  const mag = gm / (denom * denom);
  const ax = -(x / r) * mag;
  const az = -(z / r) * mag;
  return {
    x: x + vx * dt + 0.5 * ax * dt * dt,
    z: z + vz * dt + 0.5 * az * dt * dt,
    vx: vx + ax * dt,
    vz: vz + az * dt,
    r,
  };
}

export function computeSlingshotPreview(
  level: MissionLevel,
  angleDeg: number,
  power: number,
): { points: TrailPoint3D[]; hitsHorizon: boolean } {
  const hole = getHoleSpec(level);
  const launch = getSlingshotLaunchPoint(level);
  const rad = (angleDeg * Math.PI) / 180;
  const speed = SLINGSHOT_UNIT * (0.34 + (power / 100) * 0.62);

  let px = launch.x;
  let pz = launch.z;
  let pvx = Math.cos(rad) * speed;
  let pvz = Math.sin(rad) * speed;
  let hitsHorizon = false;

  const points: TrailPoint3D[] = [{ x: px, y: evalGravityWellY(px, pz) + 0.25, z: pz }];
  const maxX = SLINGSHOT_UNIT * 0.85;
  const maxZ = SLINGSHOT_UNIT * 0.62;

  for (let i = 0; i < hole.previewSteps; i += 1) {
    const step = stepPaczynskiWiita(px, pz, pvx, pvz, 0.016, hole.gmScale);
    px = step.x;
    pz = step.z;
    pvx = step.vx;
    pvz = step.vz;
    points.push({ x: px, y: evalGravityWellY(px, pz) + 0.25, z: pz });

    if (step.r <= SLINGSHOT_HORIZON_R) {
      hitsHorizon = true;
      break;
    }
    if (Math.abs(px) > maxX || Math.abs(pz) > maxZ) {
      break;
    }
  }

  return { points, hitsHorizon };
}

function setupSlingshotHole(sim: SimState, level: MissionLevel): void {
  const hole = getHoleSpec(level);
  const launch = getSlingshotLaunchPoint(level);
  sim.m4SubState = 'aiming';
  sim.m4AngleDeg = hole.defaultAngle;
  sim.m4Power = hole.defaultPower;
  sim.m4ShotsUsed = 0;
  sim.m4ProbeX = launch.x;
  sim.m4ProbeZ = launch.z;
  sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
  sim.m4ProbeVx = 0;
  sim.m4ProbeVz = 0;
  sim.m4Trail = [];
  sim.m4FlightTime = 0;
  sim.m4Buoys = hole.buoys.map((b) => ({
    rx: b.rx * SLINGSHOT_UNIT,
    rz: b.ry * SLINGSHOT_UNIT,
    collected: false,
    label: b.label,
  }));
}

export function createSim(
  mission: MissionId,
  level: MissionLevel,
  phase: MissionPhase = 'briefing',
): SimState {
  const dockSpec = getDockingTargetSpec(level);
  const holeSpec = getHoleSpec(level);
  const launch = getSlingshotLaunchPoint(level);

  const sim: SimState = {
    mission,
    level,
    phase,
    time: 0,
    cinematicTimer: 0,
    cinematicDuration: 2.0,
    shake: 0,
    loseReasonOverride: null,
    nextEntityId: 100,
    particles: [],

    m1RangerRpm: dockSpec.startRpm,
    m1RpmVel: 0,
    m1EnduranceAngle: 0,
    m1HorizonRoll: 0,
    m1AlignX: 0,
    m1AlignY: 0.24,
    m1AlignVy: 0,
    m1LockProgress: 0,
    m1LockReadyChimed: false,
    m1Approach: 0,
    m1GraceTimer: 1.4,
    m1Hull: 3,
    m1Invuln: 0,
    m1RcsYawThrust: 0,
    m1RcsPitchThrust: 0,
    m1RcsBrake: false,

    m2X: 0,
    m2Y: 2.3,
    m2Vx: 0,
    m2Vy: 0,
    m2Roll: 0,
    m2Pitch: 0,
    m2GraceTimer: 1.8,
    m2Fuel: 100,
    m2Staged: false,
    m2StageDrop: null,
    m2Progress: 0,
    m2EarthYears: 0,
    m2Hull: 3,
    m2Invuln: 0,
    m2WaveDistance: 12.0,
    m2Burning: false,
    m2Items: [
      {
        id: 1,
        x: 2.6,
        y: 3.1,
        z: -32,
        vx: 0,
        vy: 0,
        vz: 15.5,
        r: 0.9,
        rx: 0,
        ry: 0,
        rz: 0,
        vRot: 1.8,
        kind: 'fuel',
      },
      {
        id: 2,
        x: -3.2,
        y: 4.0,
        z: -48,
        vx: 0,
        vy: 0,
        vz: 16.5,
        r: 0.9,
        rx: 0.4,
        ry: 0.2,
        rz: 0,
        vRot: -1.9,
        kind: 'fuel',
      },
    ],
    m2SpawnTimer: 0.95,

    m3TurretYaw: 0,
    m3TurretPitch: 0.42,
    m3FireCooldown: 0,
    m3MuzzleFlash: 0,
    m3OverdriveTimer: 0,
    m3OverdriveCharge: 100,
    m3SkyFlash: 0,
    m3ShieldHitFlash: 0,
    m3Blocks: [],
    m3Shards: [],
    m3Bolts: [],
    m3Destroyed: 0,
    m3Hull: 3,
    m3Invuln: 0,
    m3SpawnTimer: 0.75,
    m3LabelCursor: 0,

    m4SubState: 'aiming',
    m4AngleDeg: holeSpec.defaultAngle,
    m4Power: holeSpec.defaultPower,
    m4ShotsUsed: 0,
    m4MaxShots: 5,
    m4TotalShots: 0,
    m4ProbeX: launch.x,
    m4ProbeY: evalGravityWellY(launch.x, launch.z) + 0.25,
    m4ProbeZ: launch.z,
    m4ProbeVx: 0,
    m4ProbeVz: 0,
    m4Trail: [],
    m4FlightTime: 0,
    m4Buoys: [],
  };

  setupSlingshotHole(sim, level);
  return sim;
}

export function startSimPlay(sim: SimState): SimEvent[] {
  if (sim.phase !== 'briefing') return [];
  sim.phase = 'playing';
  return [{ type: 'point' }];
}
function updateWinningCinematic(sim: SimState, dt: number): void {
  sim.cinematicTimer += dt;
  const t = clamp(sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration), 0, 1);

  if (sim.mission === 'docking') {
    const spec = getDockingTargetSpec(sim.level);
    sim.m1RangerRpm = lerp(sim.m1RangerRpm, spec.targetRpm, Math.min(1, dt * 6));
    sim.m1AlignX = lerp(sim.m1AlignX, 0, Math.min(1, dt * 7));
    sim.m1AlignY = lerp(sim.m1AlignY, 0, Math.min(1, dt * 7));
    sim.m1LockProgress = lerp(sim.m1LockProgress, 1, Math.min(1, dt * 6));
    sim.m1Approach = lerp(sim.m1Approach, 1, Math.min(1, dt * 3.2));
    sim.m1RcsYawThrust = 0;
    sim.m1RcsPitchThrust = 0;
    sim.m1RcsBrake = true;
  } else if (sim.mission === 'miller') {
    sim.m2Burning = true;
    sim.m2Roll = lerp(sim.m2Roll, 0, Math.min(1, dt * 4));
    sim.m2Pitch = lerp(sim.m2Pitch, 0.55, Math.min(1, dt * 4));
    sim.m2Y = lerp(sim.m2Y, 7.6, Math.min(1, dt * 1.8));
    sim.m2WaveDistance += 7.5 * dt;
    if (Math.random() < 0.75) {
      sim.particles.push({
        x: sim.m2X + (Math.random() - 0.5) * 0.4,
        y: sim.m2Y - 0.2,
        z: 1.5,
        vx: (Math.random() - 0.5) * 1.2,
        vy: -1.8,
        vz: 8.5,
        life: 0.4,
        maxLife: 0.4,
        size: 0.25,
        color: 0x00e6ff,
      });
    }
  } else if (sim.mission === 'mann') {
    sim.m3TurretPitch = lerp(sim.m3TurretPitch, 0.25, Math.min(1, dt * 3));
    for (let i = 0; i < sim.m3Shards.length; i += 1) {
      const s = sim.m3Shards[i];
      if (!s) continue;
      s.life -= dt;
      s.vy -= 9.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vRx * dt;
    }
    sim.m3Shards = sim.m3Shards.filter((s) => s.life > 0);
  } else if (sim.mission === 'slingshot') {
    const res = stepPaczynskiWiita(
      sim.m4ProbeX,
      sim.m4ProbeZ,
      sim.m4ProbeVx * (1 + dt * 0.16),
      sim.m4ProbeVz * (1 + dt * 0.16),
      0.016,
    );
    if (res.r > SLINGSHOT_HORIZON_R * 1.08) {
      sim.m4ProbeX = res.x;
      sim.m4ProbeZ = res.z;
      sim.m4ProbeY = evalGravityWellY(res.x, res.z) + 0.25;
      sim.m4ProbeVx = res.vx;
      sim.m4ProbeVz = res.vz;
      sim.m4Trail.push({ x: sim.m4ProbeX, y: sim.m4ProbeY, z: sim.m4ProbeZ });
      if (sim.m4Trail.length > 180) {
        sim.m4Trail.shift();
      }
    }
  }

  if (t >= 1) {
    sim.phase = 'won';
  }
}

export function stepSim(sim: SimState, input: SimInput, dt: number): SimEvent[] {
  const events: SimEvent[] = [];
  sim.time += dt;
  sim.shake = Math.max(0, sim.shake - dt * 2.5);

  if (sim.phase === 'briefing') {
    if (sim.mission === 'docking') {
      sim.m1EnduranceAngle += dt * 0.35;
      sim.m1HorizonRoll += dt * 0.12;
    }
  } else if (sim.phase === 'playing') {
    switch (sim.mission) {
      case 'docking':
        updateDocking(sim, input, dt, events);
        break;
      case 'miller':
        updateMiller(sim, input, dt, events);
        break;
      case 'mann':
        updateMann(sim, input, dt, events);
        break;
      case 'slingshot':
        updateSlingshot(sim, input, dt, events);
        break;
    }
  } else if (sim.phase === 'winning') {
    updateWinningCinematic(sim, dt);
  }

  const nextParticles: Particle3D[] = [];
  for (let i = 0; i < sim.particles.length; i += 1) {
    const p = sim.particles[i];
    if (!p) continue;
    p.life -= dt;
    if (p.life > 0) {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      nextParticles.push(p);
    }
  }
  sim.particles = nextParticles;

  return events;
}

export function buildHudSnapshot(sim: SimState): HudSnapshot {
  const meta = getMissionMeta(sim.mission);
  const lvlInfo = getLevelDescription(sim.mission, sim.level);
  const rawWinBody = lvlInfo.winBody.replace(
    SIM_SHOT_TOKEN,
    String(sim.level < 3 ? sim.m4ShotsUsed : sim.m4TotalShots),
  );
  const outcomeTitle = sim.phase === 'won' ? lvlInfo.winTitle : meta.loseTitle;
  const outcomeBody =
    sim.phase === 'lost' && sim.loseReasonOverride
      ? sim.loseReasonOverride
      : sim.phase === 'won'
        ? rawWinBody
        : meta.loseBody;

  const levelBadge = `LV ${sim.level}/3`;
  const cinematicProgress =
    sim.phase === 'winning'
      ? clamp(sim.cinematicTimer / Math.max(0.1, sim.cinematicDuration), 0, 1)
      : 0;

  if (sim.mission === 'docking') {
    const spec = getDockingTargetSpec(sim.level);
    const rpmDiff = Math.abs(spec.targetRpm - sim.m1RangerRpm);
    const gForce = Math.pow(sim.m1RangerRpm / 67, 2) * 160.8;
    const dist = Math.hypot(sim.m1AlignX, sim.m1AlignY);
    const lockPct = Math.round(sim.m1LockProgress * 100);
    return {
      phase: sim.phase,
      level: sim.level,
      levelBadge,
      metrics: [
        {
          label: `RPM/${spec.targetRpm.toFixed(0)}`,
          value: `${sim.m1RangerRpm.toFixed(1)}`,
          tone: rpmDiff <= spec.rpmTol ? 'green' : rpmDiff <= 10 ? 'amber' : 'cyan',
        },
        {
          label: 'ASSE',
          value: dist <= spec.distTol ? 'OK' : `${Math.round(dist * 68)}m`,
          tone: dist <= spec.distTol ? 'green' : 'amber',
        },
        {
          label: 'G',
          value: `${gForce.toFixed(0)}g`,
          tone: gForce > 130 ? 'amber' : 'neutral',
        },
      ],
      pillText:
        sim.phase === 'winning'
          ? 'DOCKED ✓'
          : sim.m1LockProgress >= 0.72
            ? 'DOCK READY!'
            : `LOCK ${lockPct}% · ${sim.m1Hull}/3`,
      pillTone:
        sim.phase === 'winning' || sim.m1LockProgress >= 0.72
          ? 'green'
          : sim.m1Hull <= 1
            ? 'danger'
            : 'cyan',
      outcomeTitle,
      outcomeBody,
      cinematicProgress,
    };
  }

  if (sim.mission === 'miller') {
    const spec = getMillerTargetSpec(sim.level);
    const stageReady = sim.m2Fuel <= 50 && !sim.m2Staged;
    return {
      phase: sim.phase,
      level: sim.level,
      levelBadge,
      metrics: [
        {
          label: 'ORBITA',
          value: `${Math.min(100, Math.round(sim.m2Progress))}%`,
          tone: sim.m2Progress >= 75 ? 'green' : 'cyan',
        },
        {
          label: 'Δv',
          value: `${Math.round(sim.m2Fuel)}%${sim.m2Staged ? '×2' : ''}`,
          tone: sim.m2Fuel <= 22 ? 'danger' : sim.m2Fuel <= 50 ? 'amber' : 'green',
        },
        {
          label: 'EARTH',
          value: `+${sim.m2EarthYears.toFixed(1)}y`,
          tone: 'amber',
        },
      ],
      pillText:
        sim.phase === 'winning'
          ? 'ESCAPE ✓'
          : stageReady
            ? 'PREMI STAGE!'
            : sim.m2GraceTimer > 0
              ? `ONDA ${spec.waveHeightLabel}`
              : `SCUDO ${sim.m2Hull}/3`,
      pillTone:
        sim.phase === 'winning' || sim.m2Staged
          ? 'green'
          : stageReady
            ? 'cyan'
            : sim.m2Hull <= 1
              ? 'danger'
              : 'amber',
      outcomeTitle,
      outcomeBody,
      cinematicProgress,
    };
  }

  if (sim.mission === 'mann') {
    const spec = getMannTargetSpec(sim.level);
    const overdriveActive = sim.m3OverdriveTimer > 0;
    return {
      phase: sim.phase,
      level: sim.level,
      levelBadge,
      metrics: [
        {
          label: 'GHIACCIO',
          value: `${sim.m3Destroyed}/${spec.targetBlocks}`,
          tone: sim.m3Destroyed >= spec.targetBlocks - 3 ? 'green' : 'cyan',
        },
        {
          label: 'SCUDI',
          value: `${sim.m3Hull}/3`,
          tone: sim.m3Hull <= 1 ? 'danger' : 'green',
        },
        {
          label: 'RAPID',
          value: overdriveActive
            ? `${sim.m3OverdriveTimer.toFixed(1)}s`
            : sim.m3OverdriveCharge >= 100
              ? 'READY'
              : `${Math.round(sim.m3OverdriveCharge)}%`,
          tone: overdriveActive || sim.m3OverdriveCharge >= 100 ? 'amber' : 'neutral',
        },
      ],
      pillText:
        sim.phase === 'winning'
          ? 'SUBLIMATI ✓'
          : overdriveActive
            ? 'OVERDRIVE!'
            : sim.m3OverdriveCharge >= 100
              ? 'B: RAPID OK'
              : spec.stormName.split(' ')[0] ?? 'DIFESA',
      pillTone:
        sim.phase === 'winning'
          ? 'green'
          : overdriveActive
            ? 'amber'
            : sim.m3Hull <= 1
              ? 'danger'
              : 'cyan',
      outcomeTitle,
      outcomeBody,
      cinematicProgress,
    };
  }

  const collected = sim.m4Buoys.filter((b) => b.collected).length;
  const totalBuoys = sim.m4Buoys.length || 3;
  return {
    phase: sim.phase,
    level: sim.level,
    levelBadge,
    metrics: [
      {
        label: 'BOE',
        value: `${collected}/${totalBuoys}`,
        tone: collected === totalBuoys ? 'green' : 'amber',
      },
      {
        label: 'ANG',
        value: `${Math.round(sim.m4AngleDeg)}°`,
        tone: 'cyan',
      },
      {
        label: 'PWR',
        value: `${Math.round(sim.m4Power)}%`,
        tone: 'neutral',
      },
    ],
    pillText:
      sim.phase === 'winning'
        ? 'FIONDA ✓'
        : sim.m4SubState === 'flying'
          ? `LANCIO ${sim.m4ShotsUsed}/${sim.m4MaxShots}`
          : `COLPI ${sim.m4MaxShots - sim.m4ShotsUsed}`,
    pillTone:
      sim.phase === 'winning'
        ? 'green'
        : sim.m4MaxShots - sim.m4ShotsUsed <= 1
          ? 'danger'
          : sim.m4SubState === 'flying'
            ? 'amber'
            : 'cyan',
    outcomeTitle,
    outcomeBody,
    cinematicProgress,
  };
}
