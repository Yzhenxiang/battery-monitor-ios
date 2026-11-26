export const TARGET = "DEMO-A";
export const OTHER = "DEMO-B";
export const DEVICES = [
  { id: TARGET, name: "我的电池", label: "目标设备 · 模拟回放" },
  { id: OTHER, name: "备用电池", label: "示例设备 · 用于换绑演示" },
] as const;

export const REPLAY_START = Date.parse("2026-11-26T12:27:00+08:00");
export const MINUTE = 60_000;
const MAX_SAMPLE_GAP = 15_000;
const CHARGE_SECONDS = 180;
export const CHARGE_AMPS = 12;

export const ALERTS = [
  { id: "hot", name: "高温", condition: "最高温度 ≥ 60 °C" },
  { id: "cold", name: "低温", condition: "最低温度 ≤ −10 °C" },
  { id: "under", name: "电芯欠压", condition: "最低单体 ≤ 2.70 V" },
  { id: "over", name: "电芯过压", condition: "最高单体 ≥ 3.65 V" },
  { id: "delta", name: "压差过大", condition: "单体压差 ≥ 100 mV" },
  { id: "overcurrent", name: "过流", condition: "电流绝对值 ≥ 60 A" },
  { id: "lowSoc", name: "低电量", condition: "剩余电量 ≤ 15%" },
] as const;
export type AlertKey = typeof ALERTS[number]["id"];

export type Sample = {
  at: number;
  detailed?: boolean;
  /** 此采样来自已确认的骑行刹车回充。 */
  regeneration?: boolean;
  device: string;
  volts: number;
  soc: number;
  amps: number;
  rss: number;
  rated: number;
  remaining: number;
  cumulative: number;
  cycles: number;
  soh: number;
  cellMin: number;
  cellMax: number;
  cellMinIndex: number;
  cellMaxIndex: number;
  tempMin: number;
  tempMax: number;
  temps: number[];
};

export type Ride = {
  start: number;
  end: number;
  seconds: number;
  device: string;
  distance: number | null;
  route: boolean;
  ah: number;
  /** 本次骑行累计回收的电荷量，单位 Ah。 */
  recoveredAh?: number;
  /** 本次骑行累计回收的电能，单位 Wh。 */
  recoveredWh?: number;
  avgSpeed: number | null;
  ending: "manual" | "auto";
};

export type Charge = { start: number; end: number; seconds: number; ah: number; device: string };
export type AlertEvent = { id: AlertKey; at: number; device: string };
export type LocationAccess = "undetermined" | "allowed" | "denied";
export type AppSettings = {
  theme: "system" | "light" | "dark";
  rideTheme: "system" | "light" | "dark" | "aurora";
  dashboard: "simple" | "pro";
  keepAwake: boolean;
  speedLimit: number;
  rideRecording: boolean;
  autoStop: boolean;
  stopPower: number;
  stopTime: number;
  route: boolean;
  backgroundLocation: boolean;
  autoBig: boolean;
  autoConnect: boolean;
  reconnect: boolean;
  voice: boolean;
  alerts: Partial<Record<AlertKey, boolean>>;
};

export const DEFAULTS: AppSettings = {
  theme: "system", rideTheme: "system", dashboard: "simple", keepAwake: false,
  speedLimit: 80, rideRecording: true, autoStop: true, stopPower: 1.4, stopTime: 10,
  route: false, backgroundLocation: false, autoBig: true, autoConnect: true, reconnect: true,
  voice: false, alerts: {},
};

export function sampleFor(device: string, at = REPLAY_START, updates: Partial<Sample> = {}): Sample {
  const other = device === OTHER;
  const soc = updates.soc ?? (other ? 71.2 : 42.5);
  const rated = other ? 35 : 60;
  return {
    at, device, volts: other ? 71.88 : 80.06, soc, amps: -3.65, rss: -58,
    rated, remaining: rated * soc / 100, cumulative: 0.2, cycles: other ? 12 : 17,
    soh: other ? 100 : 98, cellMin: other ? 3.254 : 3.331, cellMax: other ? 3.266 : 3.341, cellMinIndex: 22, cellMaxIndex: 6,
    tempMin: 24.8, tempMax: 27.1, temps: [25.9, 26.5, 24.8, 26.4, 26.3, 27.1],
    ...updates,
  };
}

export function historyFor(device: string, latest: Sample): Sample[] {
  const result: Sample[] = [];
  const other = device === OTHER;
  for (let minutes = 360; minutes >= 1; minutes--) {
    if ((minutes >= 5 && minutes <= 7) || (minutes >= 54 && minutes <= 62)) continue;
    const trend = Math.sin(minutes * 0.37) * 0.20 + Math.sin(minutes * 0.091) * 0.27;
    const soc = Math.min(100, latest.soc + minutes * 0.068);
    result.push(sampleFor(device, latest.at - minutes * MINUTE, {
      soc, volts: latest.volts + trend + minutes * (other ? 0.003 : 0.002), amps: -3.5 + 3.0 * Math.sin(minutes * 0.31),
    }));
  }
  return [...result, latest];
}

export function watts(sample: Sample) {
  return sample.volts * sample.amps;
}

/** 方法描述：计算电池向外放电的功率，充电和静置时为零。
 * @param sample 电池采样
 * @return 电池输出功率，单位瓦
 */
export function outputWatts(sample: Sample) {
  return Math.max(0, -watts(sample));
}

export function difference(sample: Sample) {
  return Math.round((sample.cellMax - sample.cellMin) * 1000);
}

/** 方法描述：按梯形累计正向读数并跳过采样中断。
 * @param points 按时间排列的读数
 * @param value 提取参与积分的带符号读数
 * @param accepts 判断相邻两点是否属于同一类计量区间
 * @return 以小时为时间单位的积分结果
 */
function integratePositive<T extends { at: number }>(points: T[], value: (point: T) => number, accepts?: (left: T, right: T) => boolean) {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const left = points[i - 1], right = points[i];
    const span = right.at - left.at;
    // 断采区间不能靠相邻两个读数补齐
    if (span <= 0 || span > MAX_SAMPLE_GAP || (accepts && !accepts(left, right))) continue;
    const a = value(left), b = value(right);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    const positive = Math.max(a, b, 0);
    const negative = Math.min(a, b);
    const mean = negative >= 0 ? (a + b) / 2 : positive ? positive * positive / (2 * (positive - negative)) : 0;
    total += mean * span / 3_600_000;
  }
  return total;
}

/** 方法描述：累计指定方向的电流积分。
 * @param points 电流样本
 * @param direction 充电或放电
 * @return 电荷量，单位 Ah
 */
export function integrateAh(points: { at: number; amps: number }[], direction: "charge" | "discharge") {
  return integratePositive(points, point => direction === "charge" ? point.amps : -point.amps);
}

/** 方法描述：只对明确判定为动能回收的连续样本积分。
 * @param points 带有回收标记、电压和电流的采样
 * @return 累计回收电荷量和电能，分别为 Ah 和 Wh
 */
export function regenerationEnergy(points: Pick<Sample, "at" | "amps" | "volts" | "regeneration">[]) {
  const confirmed = (left: typeof points[number], right: typeof points[number]) => left.regeneration === true && right.regeneration === true;
  return {
    ah: integratePositive(points, point => point.amps, confirmed),
    wh: integratePositive(points, point => point.volts > 0 ? point.volts * point.amps : NaN, confirmed),
  };
}

export function chargeOutcome(seconds: number, braking: boolean, ending: boolean) {
  if (braking || (ending && seconds < CHARGE_SECONDS)) return { phase: "ignored" as const, ah: 0 };
  if (seconds < CHARGE_SECONDS) return { phase: "pending" as const, ah: 0 };
  const points = chargeSamples(0, 0, seconds);
  return { phase: ending ? "saved" as const : "confirmed" as const, ah: integrateAh(points, "charge") };
}

export function parkingOutcome(input: { watts: number; limit: number; seconds: number; required: number; charging: boolean; stationary: boolean | null }) {
  return input.seconds >= input.required && (input.charging ? input.stationary === true : Math.abs(input.watts) < input.limit);
}

function replaySamples(start: number, from: number, to: number, current: (seconds: number) => number) {
  const samples = [{ at: start + from * 1000, amps: current(from) }];
  for (let s = (Math.floor(from / 10) + 1) * 10; s < to; s += 10) samples.push({ at: start + s * 1000, amps: current(s) });
  if (to > from) samples.push({ at: start + to * 1000, amps: current(to) });
  return samples;
}

export const chargeSamples = (start: number, from: number, to: number) => replaySamples(start, from, to, () => CHARGE_AMPS);
export const rideSamples = (start: number, from: number, to: number) => replaySamples(start, from, to, sec => -9.2 - 2.6 * Math.sin(sec / 10 * 0.29));

export function rideSummary(device: string, start: number, seconds: number, located: boolean, traced: boolean, ending: Ride["ending"] = "manual"): Ride {
  const speed = 24.6;
  const points = rideSamples(start, 0, seconds);
  return { start, end: start + seconds * 1000, seconds, device,
    distance: located ? seconds / 3600 * speed : null,
    route: located && traced, ah: integrateAh(points, "discharge"), avgSpeed: located ? speed : null, ending };
}

export function learnRange(rides: Ride[], left: number | null) {
  const eligible = rides.filter(r => r.distance !== null && r.distance > 0 && r.ah > 0 && r.seconds >= 120);
  if (eligible.length < 2 || left == null) return null;
  const perAh = eligible.reduce((sum, r) => sum + (r.distance as number), 0) / eligible.reduce((sum, r) => sum + r.ah, 0);
  return { perAh, km: left * perAh, count: eligible.length };
}

export function batteryAlerts(sample: Sample | null, enabled: AppSettings["alerts"], fresh: boolean): AlertKey[] {
  if (!sample || !fresh) return [];
  const conditions: Record<AlertKey, boolean> = {
    hot: sample.tempMax >= 60, cold: sample.tempMin <= -10, under: sample.cellMin <= 2.7, over: sample.cellMax >= 3.65,
    delta: difference(sample) >= 100, overcurrent: Math.abs(sample.amps) >= 60, lowSoc: sample.soc <= 15,
  };
  return ALERTS.filter(a => enabled[a.id] !== false && conditions[a.id]).map(a => a.id);
}

export const number = (value: number, places = 1) => value.toFixed(places).replace(/^-/, "−");
export const clock = (time: number) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time);
export const readClock = (time: number) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(time);
export const day = (time: number) => new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit" }).format(time);
export const duration = (seconds: number) => {
  const pair = (n: number) => String(n).padStart(2, "0");
  return seconds < 3600 ? pair(Math.floor(seconds / 60)) + ":" + pair(seconds % 60) : pair(Math.floor(seconds / 3600)) + ":" + pair(Math.floor(seconds / 60) % 60) + ":" + pair(seconds % 60);
};
