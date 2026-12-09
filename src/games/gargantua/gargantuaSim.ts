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
    defaultAngle: -42,
    defaultPower: 52,
    previewSteps: 145,
    buoys: [
      { rx: -0.24, ry: -0.02, label: 'B1' },
      { rx: 0.04, ry: -0.17, label: 'B2' },
      { rx: 0.34, ry: -0.09, label: 'B3' },
    ],
    joke: 'Orbita 1/3: fionda gravitazionale classica (Paczyński-Wiita) attorno all’anello fotonico di Gargantua.',
  },
  {
    name: 'ORBITA RETROGRADA',
    launchDx: -0.43,
    launchDy: -0.25,
    defaultAngle: 36,
    defaultPower: 64,
    previewSteps: 130,
    buoys: [
      { rx: -0.22, ry: 0.06, label: 'B1' },
      { rx: 0.08, ry: 0.21, label: 'B2' },
      { rx: 0.36, ry: 0.22, label: 'B3' },
    ],
    joke: 'Orbita 2/3: ingresso inverso nel pozzo relativistico — sfiora l’orizzonte senza farti spaghettificare!',
  },
  {
    name: 'DOPPLER HAIRPIN',
    launchDx: -0.43,
    launchDy: 0.28,
    defaultAngle: -46,
    defaultPower: 58,
    previewSteps: 115,
    buoys: [
      { rx: -0.24, ry: 0.02, label: 'B1' },
      { rx: 0.04, ry: -0.15, label: 'B2' },
      { rx: 0.26, ry: 0.02, label: 'B3' },
      { rx: 0.31, ry: 0.2, label: 'B4' },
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

const ICE_LABELS: readonly string[] = [
  '917 kg/m³',
  'ARCHIMEDE!',
  'BUOYANCY FAIL',
  'NO AEROGEL',
  'ρ = 0.92',
  'GRAVITÀ!',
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

function stepPaczynskiWiita(
  x: number,
  z: number,
  vx: number,
  vz: number,
  dt: number,
): { x: number; z: number; vx: number; vz: number; r: number } {
  const r = Math.max(SLINGSHOT_RS * 0.5, Math.hypot(x, z));
  const gm = SLINGSHOT_UNIT * SLINGSHOT_UNIT * SLINGSHOT_UNIT * 0.015;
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
    const step = stepPaczynskiWiita(px, pz, pvx, pvz, 0.016);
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

function spawnParticleBurst(
  sim: SimState,
  x: number,
  y: number,
  z: number,
  color: number,
  count: number,
  speed: number,
): void {
  for (let i = 0; i < count; i += 1) {
    const theta = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
    const phi = (Math.random() - 0.5) * Math.PI * 0.85;
    const spd = speed * (0.4 + Math.random() * 0.75);
    sim.particles.push({
      x,
      y,
      z,
      vx: Math.cos(theta) * Math.cos(phi) * spd,
      vy: Math.sin(phi) * spd + speed * 0.15,
      vz: Math.sin(theta) * Math.cos(phi) * spd,
      life: 0.35 + Math.random() * 0.35,
      maxLife: 0.7,
      size: 0.14 + Math.random() * 0.22,
      color,
    });
  }
}

function spawnIceShards3D(sim: SimState, x: number, y: number, z: number, count: number): void {
  const tints = [0xe0f2fe, 0xbae6fd, 0x7dd3fc, 0x38bdf8];
  for (let i = 0; i < count; i += 1) {
    const a = Math.random() * Math.PI * 2;
    const spd = 2.8 + Math.random() * 6.5;
    sim.m3Shards.push({
      x,
      y,
      z,
      vx: Math.cos(a) * spd,
      vy: 1.5 + Math.random() * 4.5,
      vz: Math.sin(a) * spd,
      rx: Math.random() * Math.PI,
      ry: Math.random() * Math.PI,
      rz: Math.random() * Math.PI,
      vRx: (Math.random() - 0.5) * 14,
      vRy: (Math.random() - 0.5) * 14,
      size: 0.22 + Math.random() * 0.3,
      life: 0.65 + Math.random() * 0.45,
      maxLife: 1.1,
      color: tints[i % tints.length] ?? 0xbae6fd,
    });
  }
}

export function setMannTurretAim(sim: SimState, yaw: number, pitch: number): void {
  sim.m3TurretYaw = clamp(yaw, -0.95, 0.95);
  sim.m3TurretPitch = clamp(pitch, 0.12, 1.12);
}

export function setSlingshotAim(sim: SimState, angleDeg: number, power: number): void {
  if (sim.m4SubState !== 'aiming') return;
  sim.m4AngleDeg = clamp(angleDeg, -82, 82);
  sim.m4Power = clamp(power, 22, 100);
}

function fireMannBolt(sim: SimState, events: SimEvent[]): void {
  const overdrive = sim.m3OverdriveTimer > 0;
  const speed = overdrive ? 36 : 27;
  const pivotY = 1.45;
  const barrelLen = 1.55;
  const offsets = overdrive ? [-0.055, 0.055] : [-0.018, 0.018];

  for (let i = 0; i < offsets.length; i += 1) {
    const yaw = sim.m3TurretYaw + (offsets[i] ?? 0);
    const pitch = sim.m3TurretPitch;
    const dirX = Math.sin(yaw) * Math.cos(pitch);
    const dirY = Math.sin(pitch);
    const dirZ = -Math.cos(yaw) * Math.cos(pitch);
    const mx = dirX * barrelLen;
    const my = pivotY + dirY * barrelLen;
    const mz = dirZ * barrelLen;

    sim.m3Bolts.push({
      x: mx,
      y: my,
      z: mz,
      prevX: mx,
      prevY: my,
      prevZ: mz,
      vx: dirX * speed,
      vy: dirY * speed,
      vz: dirZ * speed,
      overdrive,
    });
  }

  sim.m3MuzzleFlash = 0.12;
  sim.m3FireCooldown = overdrive ? 0.095 : 0.21;
  events.push({ type: 'shoot' });
}

export function triggerMannShot(sim: SimState): SimEvent[] {
  const events: SimEvent[] = [];
  if (sim.phase === 'playing' && sim.mission === 'mann' && sim.m3FireCooldown <= 0) {
    fireMannBolt(sim, events);
  }
  return events;
}

export function startSimPlay(sim: SimState): SimEvent[] {
  if (sim.phase !== 'briefing') return [];
  sim.phase = 'playing';
  return [{ type: 'point' }];
}

function enterWinningCinematic(sim: SimState, duration: number, events: SimEvent[]): void {
  sim.phase = 'winning';
  sim.cinematicTimer = 0;
  sim.cinematicDuration = duration;
  events.push({ type: sim.level < 3 ? 'levelUp' : 'win' });
}

function updateDocking(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const spec = getDockingTargetSpec(sim.level);
  sim.m1Invuln = Math.max(0, sim.m1Invuln - dt);
  sim.m1GraceTimer = Math.max(0, sim.m1GraceTimer - dt);

  sim.m1RcsYawThrust = Math.abs(input.x) > 0.08 ? Math.sign(input.x) : 0;
  sim.m1RcsPitchThrust = Math.abs(input.y) > 0.08 ? Math.sign(input.y) : 0;
  sim.m1RcsBrake = input.actionB;

  if (Math.abs(input.x) > 0.04) {
    const rpmErr = Math.abs(spec.targetRpm - sim.m1RangerRpm);
    const gain = rpmErr < 5 ? 36 : 58;
    sim.m1RpmVel += input.x * gain * dt;
  } else {
    sim.m1RpmVel *= Math.exp(-3.8 * dt);
  }

  if (input.actionB) {
    sim.m1RpmVel *= Math.exp(-9.5 * dt);
    sim.m1AlignVy *= Math.exp(-8.5 * dt);
  }

  sim.m1RangerRpm = clamp(sim.m1RangerRpm + sim.m1RpmVel * dt, 0, 96);
  sim.m1RpmVel = clamp(sim.m1RpmVel, -38, 38);

  if (Math.abs(input.y) > 0.04) {
    sim.m1AlignVy += input.y * 4.5 * dt;
  }
  if (sim.m1GraceTimer <= 0 && Math.abs(sim.m1AlignY) > 0.07) {
    const centrif =
      Math.sign(sim.m1AlignY) *
      Math.min(1.0 * spec.centrifMult, Math.abs(sim.m1AlignY) * 1.05 * spec.centrifMult);
    sim.m1AlignVy += centrif * dt;
  }
  sim.m1AlignVy *= Math.exp(-3.6 * dt);
  sim.m1AlignY += sim.m1AlignVy * dt;

  const rpmErr = Math.abs(spec.targetRpm - sim.m1RangerRpm);
  const swayAmp = Math.min(0.35, rpmErr * 0.0125) * (input.actionB ? 0.35 : 1) * spec.centrifMult;
  const targetX = Math.sin(sim.time * 2.6) * swayAmp;
  sim.m1AlignX = lerp(sim.m1AlignX, targetX, Math.min(1, dt * 6));

  if (Math.abs(sim.m1AlignY) > 1.0) {
    const sgn = Math.sign(sim.m1AlignY);
    sim.m1AlignY = sgn * 0.76;
    sim.m1AlignVy = -sgn * 0.38;
    if (sim.m1Invuln <= 0 && sim.m1GraceTimer <= 0) {
      sim.m1Hull -= 1;
      sim.m1Invuln = 1.2;
      sim.shake = 1.0;
      events.push({ type: 'hit', text: 'FORZA CENTRIFUGA! -1', color: '#EF4444' });
      if (sim.m1Hull <= 0) {
        sim.phase = 'lost';
        events.push({ type: 'fail' });
        return;
      }
    }
  }

  const relRadPerSec = ((spec.targetRpm - sim.m1RangerRpm) / 60) * Math.PI * 2 * 0.55;
  sim.m1EnduranceAngle += relRadPerSec * dt;
  sim.m1HorizonRoll += relRadPerSec * 0.72 * dt;

  const distErr = Math.hypot(sim.m1AlignX, sim.m1AlignY);
  const inSync = rpmErr <= spec.rpmTol && distErr <= spec.distTol;
  if (inSync) {
    sim.m1LockProgress = clamp(sim.m1LockProgress + dt * spec.lockRate, 0, 1);
  } else {
    sim.m1LockProgress = clamp(sim.m1LockProgress - dt * 0.25, 0, 1);
  }

  const approachSpeed = 0.024 + (inSync ? 0.085 : 0.015) + sim.m1LockProgress * 0.09;
  sim.m1Approach = clamp(sim.m1Approach + dt * approachSpeed, 0, 1);

  if (sim.m1LockProgress >= 0.72 && !sim.m1LockReadyChimed) {
    sim.m1LockReadyChimed = true;
    events.push({ type: 'lockReady' });
  } else if (sim.m1LockProgress < 0.65) {
    sim.m1LockReadyChimed = false;
  }

  if (input.justPressedA) {
    if (sim.m1LockProgress >= 0.72) {
      spawnParticleBurst(sim, 0, 0, -6, 0x10b981, 28, 7);
      enterWinningCinematic(sim, 2.0, events);
    } else if (sim.m1Invuln <= 0) {
      sim.m1Hull -= 1;
      sim.m1Invuln = 1.05;
      sim.shake = 0.9;
      sim.m1AlignVy += (sim.m1AlignY >= 0 ? 1 : -1) * 0.7;
      events.push({ type: 'hit', text: 'NO SYNC! -1 HULL', color: '#EF4444' });
      if (sim.m1Hull <= 0) {
        sim.phase = 'lost';
        sim.loseReasonOverride =
          'Hai premuto DOCK fuori sincronia tre volte: collare del Ranger sbriciolato contro la giuntura dell’Endurance!';
        events.push({ type: 'fail' });
      }
    }
  }
}

function updateMiller(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const spec = getMillerTargetSpec(sim.level);
  sim.m2GraceTimer = Math.max(0, sim.m2GraceTimer - dt);
  sim.m2Invuln = Math.max(0, sim.m2Invuln - dt);
  sim.m2EarthYears += dt * 3.1;
  sim.m2Burning = input.actionA;

  const gravity = sim.m2GraceTimer > 0 ? 5.2 : spec.gravity;

  if (input.actionA) {
    const burnRate = sim.m2Staged ? 6.4 : 10.6;
    const hasFuel = sim.m2Fuel > 0;
    sim.m2Fuel = Math.max(0, sim.m2Fuel - burnRate * dt);
    const upPower = hasFuel ? (sim.m2Staged ? 30.5 : 22.8) : 14.5;
    sim.m2Vy += upPower * dt;
    sim.m2Progress += (sim.m2Staged ? 9.6 : 5.4) * spec.progressMult * dt;
    sim.m2WaveDistance = clamp(sim.m2WaveDistance + (sim.m2Staged ? 3.8 : 2.1) * dt, 0, 26);

    if (Math.random() < 0.78) {
      sim.particles.push({
        x: sim.m2X + (Math.random() - 0.5) * 0.45,
        y: sim.m2Y - 0.15,
        z: 1.5,
        vx: (Math.random() - 0.5) * 1.4,
        vy: -1.4 + (Math.random() - 0.5) * 0.8,
        vz: 7.5 + Math.random() * 4.5,
        life: 0.34 + Math.random() * 0.2,
        maxLife: 0.54,
        size: sim.m2Staged ? 0.24 : 0.3,
        color: sim.m2Staged || sim.m2Progress > 60 ? 0x00e6ff : 0xe2e8f0,
      });
    }
  } else {
    sim.m2Progress += (sim.m2Staged ? 2.4 : 1.35) * spec.progressMult * dt;
    if (sim.m2GraceTimer <= 0) {
      sim.m2WaveDistance = clamp(
        sim.m2WaveDistance - (2.6 - spec.wavePushBias * 0.4) * dt,
        0,
        26,
      );
    }
  }

  if (input.justPressedB && !sim.m2Staged) {
    if (sim.m2Fuel > 50) {
      events.push({ type: 'point', text: 'FUEL > 50% · ATTENDI', color: '#F6E29C' });
    } else {
      sim.m2Staged = true;
      sim.m2Fuel = Math.min(100, sim.m2Fuel + 26);
      sim.m2Vy += 5.4;
      sim.m2Progress += 7;
      sim.m2WaveDistance = clamp(sim.m2WaveDistance + 5.2, 0, 26);
      sim.m2StageDrop = {
        x: sim.m2X,
        y: sim.m2Y - 0.35,
        z: 1.1,
        vx: (Math.random() - 0.5) * 1.5,
        vy: -2.0,
        vz: 5.5,
        rx: 0,
        rz: 0,
        active: true,
      };
      spawnParticleBurst(sim, sim.m2X, sim.m2Y, 1.2, 0x00e6ff, 18, 6);
      events.push({ type: 'powerup', text: 'STAGE 1 SGANCIATO! Δv ×2', color: '#00E6FF' });
    }
  }

  const latAcc = sim.m2Staged ? 34 : 27;
  sim.m2Vx += input.x * latAcc * dt;
  sim.m2Vy -= input.y * 10.5 * dt;
  sim.m2Vy -= gravity * dt;

  sim.m2Vx *= Math.exp(-3.2 * dt);
  sim.m2Vy *= Math.exp(-1.55 * dt);

  sim.m2X = clamp(sim.m2X + sim.m2Vx * dt, -8.2, 8.2);
  sim.m2Y += sim.m2Vy * dt;

  sim.m2Roll = lerp(sim.m2Roll, clamp(-sim.m2Vx * 0.065, -0.62, 0.62), Math.min(1, dt * 10));
  sim.m2Pitch = lerp(sim.m2Pitch, clamp(sim.m2Vy * 0.05, -0.45, 0.58), Math.min(1, dt * 8));

  if (sim.m2Y < 1.05) {
    sim.m2Y = 1.05;
    sim.m2Vy = Math.max(sim.m2Vy, 2.8);
    if (sim.m2Progress < 35 && Math.random() < 0.65) {
      spawnParticleBurst(sim, sim.m2X, 0.25, 0.5, 0xbae6fd, 3, 3.5);
    }
  }
  if (sim.m2Y > 8.4) {
    sim.m2Y = 8.4;
    sim.m2Vy = Math.min(0, sim.m2Vy);
  }

  if (sim.m2StageDrop && sim.m2StageDrop.active) {
    sim.m2StageDrop.vy -= 9.8 * dt;
    sim.m2StageDrop.x += sim.m2StageDrop.vx * dt;
    sim.m2StageDrop.y += sim.m2StageDrop.vy * dt;
    sim.m2StageDrop.z += sim.m2StageDrop.vz * dt;
    sim.m2StageDrop.rx += 3.2 * dt;
    sim.m2StageDrop.rz += 2.4 * dt;
    if (sim.m2StageDrop.y < -1 || sim.m2StageDrop.z > 14) {
      sim.m2StageDrop.active = false;
    }
  }

  if (sim.m2WaveDistance <= 1.25 && sim.m2GraceTimer <= 0) {
    if (sim.m2Invuln <= 0) {
      sim.m2Hull -= 1;
      sim.m2Invuln = 1.35;
      sim.shake = 1.1;
      sim.m2Vy = 6.2;
      sim.m2WaveDistance = 9.0;
      spawnParticleBurst(sim, sim.m2X, sim.m2Y, 1.0, 0xe0f2fe, 18, 6.5);
      events.push({
        type: 'hit',
        text: sim.m2Progress > 55 ? 'TURBOLENZA! -1 SCUDO' : 'CRESTA ONDA! -1 SCUDO',
        color: '#EF4444',
      });
      if (sim.m2Hull <= 0) {
        sim.phase = 'lost';
        events.push({ type: 'fail' });
        return;
      }
    } else {
      sim.m2WaveDistance = 4.5;
    }
  }

  sim.m2SpawnTimer -= dt;
  if (sim.m2SpawnTimer <= 0) {
    sim.m2SpawnTimer = (0.68 + Math.random() * 0.42) / spec.itemSpeedMult;
    const fuelBias = sim.m2Fuel < 45 ? 0.58 : 0.44;
    const kind: 'fuel' | 'debris' = Math.random() < fuelBias ? 'fuel' : 'debris';
    sim.nextEntityId += 1;
    sim.m2Items.push({
      id: sim.nextEntityId,
      x: (Math.random() - 0.5) * 14.5,
      y: 1.5 + Math.random() * 5.8,
      z: -56,
      vx: (Math.random() - 0.5) * 1.4,
      vy: (Math.random() - 0.5) * 0.5,
      vz: (20 + Math.random() * 8 + (sim.m2Staged ? 6 : 0)) * spec.itemSpeedMult,
      r: kind === 'fuel' ? 0.92 : 0.85 + Math.random() * 0.25,
      rx: Math.random() * Math.PI,
      ry: Math.random() * Math.PI,
      rz: Math.random() * Math.PI,
      vRot: (Math.random() - 0.5) * 4.2,
      kind,
    });
  }

  const remaining: MillerItem3D[] = [];
  for (let i = 0; i < sim.m2Items.length; i += 1) {
    const item = sim.m2Items[i];
    if (!item) continue;
    item.x += item.vx * dt;
    item.y = clamp(item.y + item.vy * dt, 1.1, 7.6);
    item.z += item.vz * dt;
    item.rx += item.vRot * dt;
    item.ry += item.vRot * 0.7 * dt;

    if (Math.abs(item.z) < 1.55) {
      const d = Math.hypot(item.x - sim.m2X, item.y - sim.m2Y);
      if (d < item.r + 1.18) {
        if (item.kind === 'fuel') {
          sim.m2Fuel = Math.min(100, sim.m2Fuel + 20);
          sim.m2Progress += 3.5 * spec.progressMult;
          spawnParticleBurst(sim, item.x, item.y, item.z, 0x00e6ff, 14, 5.2);
          events.push({ type: 'point', text: 'Δv +20%', color: '#00E6FF' });
        } else if (sim.m2Invuln <= 0) {
          sim.m2Hull -= 1;
          sim.m2Invuln = 1.2;
          sim.shake = 0.95;
          spawnParticleBurst(sim, item.x, item.y, item.z, 0xd4af37, 16, 6);
          events.push({ type: 'hit', text: 'DETRITO! -1 SCUDO', color: '#EF4444' });
          if (sim.m2Hull <= 0) {
            sim.phase = 'lost';
            events.push({ type: 'fail' });
            return;
          }
        }
        continue;
      }
    }

    if (item.z < 12) {
      remaining.push(item);
    }
  }
  sim.m2Items = remaining;

  if (sim.m2Progress >= 100) {
    sim.m2Progress = 100;
    spawnParticleBurst(sim, sim.m2X, sim.m2Y, 0, 0x10b981, 26, 7.5);
    enterWinningCinematic(sim, 2.1, events);
  }
}

function updateMann(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const spec = getMannTargetSpec(sim.level);

  sim.m3Invuln = Math.max(0, sim.m3Invuln - dt);
  sim.m3FireCooldown = Math.max(0, sim.m3FireCooldown - dt);
  sim.m3MuzzleFlash = Math.max(0, sim.m3MuzzleFlash - dt);
  sim.m3SkyFlash = Math.max(0, sim.m3SkyFlash - dt * 3.4);
  sim.m3ShieldHitFlash = Math.max(0, sim.m3ShieldHitFlash - dt * 3.2);

  if (sim.m3OverdriveTimer > 0) {
    sim.m3OverdriveTimer = Math.max(0, sim.m3OverdriveTimer - dt);
  } else {
    sim.m3OverdriveCharge = Math.min(100, sim.m3OverdriveCharge + dt * 20);
  }

  if (input.justPressedB && sim.m3OverdriveCharge >= 100 && sim.m3OverdriveTimer <= 0) {
    sim.m3OverdriveTimer = 3.6;
    sim.m3OverdriveCharge = 0;
    events.push({ type: 'powerup', text: 'OVERDRIVE 3×!', color: '#F6E29C' });
  }

  if (Math.abs(input.x) > 0.04) {
    sim.m3TurretYaw = clamp(sim.m3TurretYaw + input.x * 2.15 * dt, -0.95, 0.95);
  }
  if (Math.abs(input.y) > 0.04) {
    sim.m3TurretPitch = clamp(sim.m3TurretPitch - input.y * 1.55 * dt, 0.12, 1.12);
  }

  if (input.actionA && sim.m3FireCooldown <= 0) {
    fireMannBolt(sim, events);
  }

  const nextShards: IceShard3D[] = [];
  for (let i = 0; i < sim.m3Shards.length; i += 1) {
    const s = sim.m3Shards[i];
    if (!s) continue;
    s.life -= dt;
    if (s.life > 0) {
      s.vy -= 9.5 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;
      s.rx += s.vRx * dt;
      s.ry += s.vRy * dt;
      nextShards.push(s);
    }
  }
  sim.m3Shards = nextShards;

  sim.m3SpawnTimer -= dt;
  if (
    sim.m3SpawnTimer <= 0 &&
    sim.m3Destroyed + sim.m3Blocks.length < spec.targetBlocks &&
    sim.m3Blocks.length < spec.maxConcurrent
  ) {
    const progressRatio = sim.m3Destroyed / spec.targetBlocks;
    sim.m3SpawnTimer = Math.max(spec.spawnMin, spec.spawnBase - progressRatio * 0.34);

    const spawnCount =
      sim.m3Destroyed + sim.m3Blocks.length + 1 < spec.targetBlocks &&
      sim.m3Blocks.length + 1 < spec.maxConcurrent &&
      Math.random() < spec.dualChance
        ? 2
        : 1;

    for (let sc = 0; sc < spawnCount; sc += 1) {
      const spawnX = (Math.random() - 0.5) * 14.5;
      const spawnY = 9.5 + Math.random() * 2.0;
      const spawnZ = -13.5 - Math.random() * 3.5;
      const targetX = (Math.random() - 0.5) * 3.4;
      const targetZ = 0.0;
      const targetY = 0.85;
      const dx = targetX - spawnX;
      const dy = targetY - spawnY;
      const dz = targetZ - spawnZ;
      const dist = Math.max(1, Math.hypot(dx, dy, dz));

      const heavy = sim.m3LabelCursor % spec.heavyMod === spec.heavyMod - 1;
      const r = heavy ? 1.12 : 0.82;
      const label = ICE_LABELS[sim.m3LabelCursor % ICE_LABELS.length] ?? '917 kg/m³';
      sim.m3LabelCursor += 1;
      sim.nextEntityId += 1;

      const fallSpd = spec.fallSpeedBase + progressRatio * 1.4 + Math.random() * 0.9;
      sim.m3SkyFlash = 0.9;
      spawnParticleBurst(sim, spawnX, spawnY, spawnZ, 0x00e6ff, 8, 4.5);

      sim.m3Blocks.push({
        id: sim.nextEntityId,
        x: spawnX,
        y: spawnY,
        z: spawnZ,
        vx: (dx / dist) * fallSpd,
        vy: (dy / dist) * fallSpd * 0.72,
        vz: (dz / dist) * fallSpd,
        r,
        hp: heavy ? (sim.level === 3 ? 3 : 2) : 1,
        maxHp: heavy ? (sim.level === 3 ? 3 : 2) : 1,
        rx: Math.random() * Math.PI,
        ry: Math.random() * Math.PI,
        rz: Math.random() * Math.PI,
        vRx: (Math.random() - 0.5) * 2.1,
        vRy: (Math.random() - 0.5) * 2.1,
        label,
        seed: sim.m3LabelCursor,
      });
    }
  }

  const activeBolts: LaserBolt3D[] = [];
  for (let i = 0; i < sim.m3Bolts.length; i += 1) {
    const b = sim.m3Bolts[i];
    if (!b) continue;
    b.prevX = b.x;
    b.prevY = b.y;
    b.prevZ = b.z;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
    if (Math.abs(b.x) < 28 && b.y > -2 && b.y < 24 && b.z > -32 && b.z < 8) {
      activeBolts.push(b);
    }
  }
  sim.m3Bolts = activeBolts;

  const survivedBlocks: IceBlock3D[] = [];
  for (let i = 0; i < sim.m3Blocks.length; i += 1) {
    const blk = sim.m3Blocks[i];
    if (!blk) continue;
    blk.vy -= spec.iceGravity * dt;
    blk.x += blk.vx * dt;
    blk.y += blk.vy * dt;
    blk.z += blk.vz * dt;
    blk.rx += blk.vRx * dt;
    blk.ry += blk.vRy * dt;

    let blockDestroyed = false;
    for (let j = sim.m3Bolts.length - 1; j >= 0; j -= 1) {
      const b = sim.m3Bolts[j];
      if (!b) continue;
      const sx = b.x - b.prevX;
      const sy = b.y - b.prevY;
      const sz = b.z - b.prevZ;
      const len2 = sx * sx + sy * sy + sz * sz;
      const tProj =
        len2 > 0.0001
          ? clamp(
              ((blk.x - b.prevX) * sx + (blk.y - b.prevY) * sy + (blk.z - b.prevZ) * sz) / len2,
              0,
              1,
            )
          : 0;
      const cx = b.prevX + sx * tProj;
      const cy = b.prevY + sy * tProj;
      const cz = b.prevZ + sz * tProj;
      const dist = Math.hypot(blk.x - cx, blk.y - cy, blk.z - cz);
      if (dist <= blk.r + 0.55) {
        sim.m3Bolts.splice(j, 1);
        blk.hp -= 1;
        spawnParticleBurst(sim, cx, cy, cz, 0xbae6fd, 7, 4.5);
        spawnIceShards3D(sim, cx, cy, cz, 4);
        if (blk.hp <= 0) {
          blockDestroyed = true;
          sim.m3Destroyed += 1;
          sim.m3OverdriveCharge = Math.min(100, sim.m3OverdriveCharge + 11);
          spawnParticleBurst(sim, blk.x, blk.y, blk.z, 0x00e6ff, 14, 6);
          spawnIceShards3D(sim, blk.x, blk.y, blk.z, 10);
          events.push({
            type: 'point',
            text: `${sim.m3Destroyed}/${spec.targetBlocks}`,
            color: '#00E6FF',
          });
          break;
        } else {
          events.push({ type: 'point', text: 'CRACK!', color: '#F6E29C' });
        }
      }
    }

    if (blockDestroyed) {
      continue;
    }

    const distToRanger = Math.hypot(blk.x, blk.y - 0.85, blk.z);
    if (blk.y <= 0.65 || distToRanger <= blk.r + 2.35) {
      spawnParticleBurst(sim, blk.x, Math.max(0.6, blk.y), blk.z, 0xef4444, 16, 6);
      spawnIceShards3D(sim, blk.x, Math.max(0.6, blk.y), blk.z, 8);
      if (sim.m3Invuln <= 0) {
        sim.m3Hull -= 1;
        sim.m3Invuln = 0.55;
        sim.m3ShieldHitFlash = 1.0;
        sim.shake = 1.0;
        events.push({ type: 'hit', text: 'ARCHIMEDE! -1 SCUDO', color: '#EF4444' });
        if (sim.m3Hull <= 0) {
          sim.phase = 'lost';
          events.push({ type: 'fail' });
          return;
        }
      }
      continue;
    }

    survivedBlocks.push(blk);
  }
  sim.m3Blocks = survivedBlocks;

  if (sim.m3Destroyed >= spec.targetBlocks) {
    sim.m3Blocks = [];
    spawnParticleBurst(sim, 0, 2.2, 0, 0x10b981, 26, 7.5);
    enterWinningCinematic(sim, 1.9, events);
  }
}

function updateSlingshot(
  sim: SimState,
  input: SimInput,
  dt: number,
  events: SimEvent[],
): void {
  const hole = getHoleSpec(sim.level);

  if (input.justPressedB) {
    const launch = getSlingshotLaunchPoint(sim.level);
    if (sim.m4SubState === 'flying') {
      sim.m4SubState = 'aiming';
      sim.m4ProbeX = launch.x;
      sim.m4ProbeZ = launch.z;
      sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
      sim.m4ProbeVx = 0;
      sim.m4ProbeVz = 0;
      sim.m4Trail = [];
      if (sim.m4ShotsUsed >= sim.m4MaxShots) {
        sim.phase = 'lost';
        sim.loseReasonOverride =
          'Hai esaurito i 5 lanci orbitali senza raccogliere tutte le boe scientifiche!';
        events.push({ type: 'fail' });
      }
      return;
    }
    sim.m4AngleDeg = hole.defaultAngle;
    sim.m4Power = hole.defaultPower;
    return;
  }

  if (sim.m4SubState === 'aiming') {
    if (Math.abs(input.x) > 0.04) {
      sim.m4AngleDeg = clamp(sim.m4AngleDeg + input.x * 58 * dt, -82, 82);
    }
    if (Math.abs(input.y) > 0.04) {
      sim.m4Power = clamp(sim.m4Power - input.y * 46 * dt, 22, 100);
    }
    if (input.justPressedA) {
      const launch = getSlingshotLaunchPoint(sim.level);
      const rad = (sim.m4AngleDeg * Math.PI) / 180;
      const speed = SLINGSHOT_UNIT * (0.34 + (sim.m4Power / 100) * 0.62);
      sim.m4ProbeX = launch.x;
      sim.m4ProbeZ = launch.z;
      sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
      sim.m4ProbeVx = Math.cos(rad) * speed;
      sim.m4ProbeVz = Math.sin(rad) * speed;
      sim.m4Trail = [{ x: sim.m4ProbeX, y: sim.m4ProbeY, z: sim.m4ProbeZ }];
      sim.m4FlightTime = 0;
      sim.m4ShotsUsed += 1;
      sim.m4TotalShots += 1;
      sim.m4SubState = 'flying';
      spawnParticleBurst(sim, sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ, 0xd4af37, 12, 4.5);
      events.push({ type: 'shoot' });
    }
    return;
  }

  sim.m4FlightTime += dt;
  const steps = dt > 0.022 ? 2 : 1;
  const subDt = 0.016;
  const maxX = SLINGSHOT_UNIT * 0.92;
  const maxZ = SLINGSHOT_UNIT * 0.68;

  for (let s = 0; s < steps; s += 1) {
    const res = stepPaczynskiWiita(
      sim.m4ProbeX,
      sim.m4ProbeZ,
      sim.m4ProbeVx,
      sim.m4ProbeVz,
      subDt,
    );
    sim.m4ProbeX = res.x;
    sim.m4ProbeZ = res.z;
    sim.m4ProbeY = evalGravityWellY(res.x, res.z) + 0.25;
    sim.m4ProbeVx = res.vx;
    sim.m4ProbeVz = res.vz;

    sim.m4Trail.push({ x: sim.m4ProbeX, y: sim.m4ProbeY, z: sim.m4ProbeZ });
    if (sim.m4Trail.length > 170) {
      sim.m4Trail.shift();
    }

    if (res.r <= SLINGSHOT_HORIZON_R) {
      spawnParticleBurst(sim, sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ, 0xef4444, 28, 7);
      sim.shake = 1.2;
      sim.phase = 'lost';
      sim.loseReasonOverride = 'Nessuna libreria 5D trovata: solo spaghettificazione!';
      events.push({ type: 'fail' });
      return;
    }

    const hitR = SLINGSHOT_UNIT * 0.072;
    for (let b = 0; b < sim.m4Buoys.length; b += 1) {
      const buoy = sim.m4Buoys[b];
      if (!buoy || buoy.collected) continue;
      if (Math.hypot(res.x - buoy.rx, res.z - buoy.rz) <= hitR) {
        buoy.collected = true;
        spawnParticleBurst(
          sim,
          buoy.rx,
          evalGravityWellY(buoy.rx, buoy.rz) + 0.35,
          buoy.rz,
          0x10b981,
          18,
          6,
        );
        events.push({ type: 'point', text: `${buoy.label} OK!`, color: '#A7F3D0' });
      }
    }

    if (sim.m4Buoys.every((b) => b.collected)) {
      spawnParticleBurst(sim, sim.m4ProbeX, sim.m4ProbeY, sim.m4ProbeZ, 0x10b981, 24, 6.5);
      enterWinningCinematic(sim, 2.1, events);
      return;
    }

    if (
      Math.abs(res.x) > maxX ||
      Math.abs(res.z) > maxZ ||
      sim.m4FlightTime > 7.2
    ) {
      if (sim.m4ShotsUsed >= sim.m4MaxShots) {
        sim.phase = 'lost';
        sim.loseReasonOverride =
          'Hai terminato tutti i 5 lanci della sonda su questa orbita senza prendere tutte le boe!';
        events.push({ type: 'fail' });
        return;
      }
      const launch = getSlingshotLaunchPoint(sim.level);
      sim.m4SubState = 'aiming';
      sim.m4ProbeX = launch.x;
      sim.m4ProbeZ = launch.z;
      sim.m4ProbeY = evalGravityWellY(launch.x, launch.z) + 0.25;
      sim.m4ProbeVx = 0;
      sim.m4ProbeVz = 0;
      sim.m4Trail = [];
      events.push({
        type: 'point',
        text: `RIPROVA (${sim.m4MaxShots - sim.m4ShotsUsed} rim.)`,
        color: '#F6E29C',
      });
      return;
    }
  }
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
