import { useEffect, useRef, useState } from "react";
import {
  ALERTS, DEFAULTS, REPLAY_START, TARGET, batteryAlerts, chargeOutcome, chargeSamples, clock, historyFor, integrateAh, number, parkingOutcome, regenerationEnergy, rideSamples, rideSummary, sampleFor,
  type AlertEvent, type AlertKey, type AppSettings, type Charge, type LocationAccess, type Ride, type Sample,
} from "./battery";

export type Status = "ready" | "broadcast" | "sync" | "waiting" | "stale" | "none";
type RideReplay = {
  start: number;
  seconds: number;
  location: boolean;
  route: boolean;
  /** 本次骑行的回收积分与模拟持续时间。 */
  recovery?: { ah: number; wh: number; seconds: number };
};
type ChargeReplay = { start: number; seconds: number };
type Trace = { at: number; text: string };

type Replay = {
  now: number;
  binding: string | null;
  latest: Record<string, Sample>;
  history: Record<string, Sample[]>;
  status: Status;
  /** 模拟设备是否在蓝牙范围内。 */
  nearby: boolean;
  /** 主动断开后暂停自动连接，直到手动重新采集或换绑。 */
  manualPause: boolean;
  /** 这次绑定在当前会话内是否已建立连接。 */
  connectedOnce: boolean;
  details: Record<string, boolean>;
  activity: AlertEvent[];
  rides: Ride[];
  charges: Charge[];
  settings: AppSettings;
  location: LocationAccess;
  ride: RideReplay | null;
  charging: ChargeReplay | null;
  chargingMessage: string;
  trace: Trace[];
};

const STORAGE_KEY = "battery-monitor:public-demo:v1";
const MAX_LOGS = 40;
const CONNECTION_DELAY = 620;
const BRAKE_SECONDS = 12;
const BRAKE_AMPS = 18;
const LOW_SOC_REPLAY = 12;
const REPLAY_SPEED = 24.6;
const PARKED_WATTS = 0.8;
const PLUGGED_WATTS = 300;
const ALERT_FRAMES: Record<AlertKey, Partial<Sample>> = {
  hot: { tempMax: 62, temps: [62, 26.5, 24.8, 26.4, 26.3, 27.1] },
  cold: { tempMin: -12, temps: [25.9, -12, 24.8, 26.4, 26.3, 27.1] },
  under: { cellMin: 2.68, cellMax: 2.73, volts: 64.8 },
  over: { cellMin: 3.62, cellMax: 3.68, volts: 87.6 },
  delta: { cellMin: 3.212, cellMax: 3.343 },
  overcurrent: { amps: -64 },
  lowSoc: { soc: LOW_SOC_REPLAY },
};

function initial(): Replay {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    const saved = JSON.parse(raw) as Replay;
    const status = saved.status === "ready" || saved.status === "sync" || saved.status === "broadcast"
      ? offlineStatus(saved) : saved.status;
    return { ...saved, status, nearby: saved.nearby ?? true, manualPause: saved.manualPause ?? false,
      connectedOnce: saved.status === "stale" && (saved.connectedOnce ?? true) };
  }
  const sample = sampleFor(TARGET);
  return {
    now: REPLAY_START, binding: TARGET, latest: { [TARGET]: sample }, history: { [TARGET]: historyFor(TARGET, sample) },
    status: "ready", nearby: true, manualPause: false, connectedOnce: true, details: { [TARGET]: true }, activity: [], rides: [], charges: [], settings: DEFAULTS,
    location: "undetermined", ride: null, charging: null, chargingMessage: "",
    trace: [{ at: REPLAY_START, text: "载入初始演示回放" }],
  };
}

/** 方法描述：依据最近一次读数区分离线缓存和首次等待。
 * @param state 当前回放状态
 * @return 断开连接后的界面状态
 */
function offlineStatus(state: Replay): Status {
  return !state.binding ? "none" : state.latest[state.binding] ? "stale" : "waiting";
}

/** 方法描述：把行驶段和回收段合并为骑行记录。
 * @param device 当前绑定设备
 * @param ride 进行中的骑行
 * @param ending 手动或自动结束
 * @return 包含回收 Ah 和 Wh 的骑行记录
 */
function rideResult(device: string, ride: RideReplay, ending: Ride["ending"] = "manual"): Ride {
  const result = rideSummary(device, ride.start, ride.seconds, ride.location, ride.route, ending);
  const seconds = result.seconds + (ride.recovery?.seconds ?? 0);
  return { ...result, seconds, end: ride.start + seconds * 1000,
    avgSpeed: result.distance != null && seconds ? result.distance * 3600 / seconds : result.avgSpeed,
    recoveredAh: ride.recovery?.ah ?? 0, recoveredWh: ride.recovery?.wh ?? 0 };
}

function reading(state: Replay): Sample | null {
  return state.binding && state.status !== "waiting" && state.status !== "none"
    ? state.latest[state.binding] ?? null : null;
}

function log(state: Replay, text: string, at = state.now): Replay {
  return { ...state, trace: [...state.trace, { at, text }].slice(-MAX_LOGS) };
}

function addSample(state: Replay, sample: Sample, status: "ready" | "broadcast" = "ready"): Replay {
  sample = { ...sample, detailed: status === "ready" };
  const historical = state.history[sample.device] ?? historyFor(sample.device, sample).slice(0, -1).map(frame => ({ ...frame, detailed: sample.detailed }));
  const prior = reading(state);
  // 重连时用断开前的完整读数判断变化，保持中的告警不重复记录。
  const priorDetailed = state.status === "ready" || (state.status === "sync" && prior?.detailed === true);
  const priorKeys = batteryAlerts(prior, state.settings.alerts, priorDetailed || state.status === "broadcast")
    .filter(id => priorDetailed || id === "lowSoc");
  const keys = batteryAlerts(sample, state.settings.alerts, true).filter(id => status === "ready" || id === "lowSoc");
  const activity = keys.filter(id => !priorKeys.includes(id)).map(id => ({ id, at: sample.at, device: sample.device }));
  return {
    ...state, status, now: sample.at,
    latest: { ...state.latest, [sample.device]: sample },
    history: { ...state.history, [sample.device]: [...historical.filter(frame => frame.at < sample.at), sample].slice(-1600) },
    details: { ...state.details, [sample.device]: status === "ready" },
    activity: [...activity, ...state.activity],
  };
}

function addElectricalReplay(state: Replay, device: string, samples: (Pick<Sample, "at" | "amps"> & Partial<Pick<Sample, "volts" | "regeneration">>)[], direction: "charge" | "discharge") {
  return samples.slice(1).reduce((next, sample, i) => {
    const previous = next.latest[device] ?? sampleFor(device, state.now);
    const ah = integrateAh([samples[i], sample], direction);
    const soc = Math.min(100, Math.max(0, previous.soc + (direction === "charge" ? 1 : -1) * ah / previous.rated * 100));
    return addSample(next, sampleFor(device, sample.at, { amps: sample.amps, volts: sample.volts ?? previous.volts, regeneration: sample.regeneration, soc, cumulative: previous.cumulative + ah }));
  }, state);
}

export function useBattery() {
  const [state, set] = useState(initial);
  const [banner, setBanner] = useState("");
  const bannerTimer = useRef<number | undefined>(undefined);
  const announced = useRef<AlertEvent | undefined>(state.activity[0]);
  const { binding, status, settings, location, ride, charging, chargingMessage, nearby, manualPause, connectedOnce } = state;
  const current = reading(state);

  function toast(text: string) {
    setBanner(text);
    window.clearTimeout(bannerTimer.current);
    bannerTimer.current = window.setTimeout(() => setBanner(""), 3600);
  }

  function voice(text: string) {
    const speech = window.speechSynthesis;
    const selected = speech?.getVoices().find(item => item.localService && item.lang.toLowerCase().startsWith("zh"));
    if (!speech || !selected) {
      toast(`播报预览：${text}（此浏览器未提供本地中文语音）`);
      return;
    }
    const message = new SpeechSynthesisUtterance(text);
    message.voice = selected;
    message.lang = selected.lang;
    speech.cancel();
    speech.speak(message);
    toast(`正在播报：${text}`);
  }

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  useEffect(() => {
    window.speechSynthesis?.getVoices();
    return () => {
      window.clearTimeout(bannerTimer.current);
    };
  }, []);

  useEffect(() => {
    const latest = state.activity[0];
    if (!latest || (latest.at === announced.current?.at && latest.id === announced.current?.id)) return;
    const newest = state.activity.filter(event => event.at === latest.at);
    announced.current = latest;
    if (settings.voice && newest.some(event => event.id === "lowSoc") && current) {
      voice(`电量偏低，剩余百分之${current.soc}`);
    }
  }, [state.activity]);

  useEffect(() => {
    if (!binding || !nearby || manualPause || (status !== "waiting" && status !== "stale")) return;
    if (!(connectedOnce ? settings.reconnect : settings.autoConnect)) return;
    set(s => {
      if (s.binding !== binding || s.status !== status || !s.nearby || s.manualPause) return s;
      if (!(s.connectedOnce ? s.settings.reconnect : s.settings.autoConnect)) return s;
      return log({ ...s, status: "sync" }, s.connectedOnce ? "开始自动重连" : "发现已绑定设备，开始自动连接");
    });
  }, [binding, nearby, manualPause, connectedOnce, status, settings.autoConnect, settings.reconnect]);

  useEffect(() => {
    if (!binding || !nearby || status !== "sync") return;
    const timer = window.setTimeout(() => {
      set(s => {
        if (s.binding !== binding || s.status !== "sync" || !s.nearby || s.manualPause) return s;
        const cached = s.latest[binding];
        const sample = cached ? { ...cached, at: s.now + 1000,
          ...(!s.ride && cached.regeneration ? { amps: 0, regeneration: false } : {}),
        } : sampleFor(binding, s.now + 1000);
        return log({ ...addSample(s, sample), connectedOnce: true }, "蓝牙连接成功，收到有效读数", sample.at);
      });
    }, CONNECTION_DELAY);
    return () => window.clearTimeout(timer);
  }, [binding, nearby, status]);

  function change<K extends keyof AppSettings>(key: K, value: AppSettings[K]) {
    set(s => ({ ...s, settings: { ...s.settings, [key]: value, ...(key === "route" && !value ? { backgroundLocation: false } : {}) } }));
  }

  function restore() {
    set(s => log({ ...s, settings: DEFAULTS }, "恢复默认设置，保留已有记录"));
    toast("已恢复默认设置，记录保留");
  }

  function link(id: string | null) {
    if (ride || charging) return;
    set(s => {
      if (s.binding === id) return s;
      const latest = { ...s.latest };
      if (id) delete latest[id];
      return log({ ...s, latest, binding: id, status: id ? "waiting" : "none", manualPause: false, connectedOnce: false },
        id ? "绑定新设备，等待首个读数" : "解除设备绑定");
    });
  }

  /** 方法描述：主动断开连接并暂停自动连接。
   * @return 无返回值
   */
  function disconnect() {
    set(s => log({ ...s, status: offlineStatus(s), manualPause: true }, "手动断开，暂停自动连接"));
  }

  /** 方法描述：更新模拟设备的蓝牙可达状态。
   * @param value 设备是否处于蓝牙范围内
   * @return 无返回值
   */
  function setNearby(value: boolean) {
    set(s => s.nearby === value ? s : log({ ...s, nearby: value, status: value ? s.status : offlineStatus(s) },
      value ? "设备进入蓝牙范围" : "设备离开蓝牙范围，停止采集"));
  }

  /** 方法描述：手动连接或采集，同时恢复自动连接。
   * @return 无返回值
   */
  function sync() {
    if (!binding || status === "sync") return;
    if (!nearby) return toast("设备不在蓝牙范围内，请先靠近设备");
    set(s => log({ ...s, status: "sync", manualPause: false }, "开始手动采集"));
  }

  function broadcast() {
    if (!binding || !nearby) return;
    set(s => s.binding ? log(addSample(s, sampleFor(s.binding, s.now + 1000), "broadcast"), "仅收到广播：电量与总电压") : s);
  }

  function showAlert(id: AlertKey) {
    if (!binding) return toast("请先绑定演示电池");
    if (!nearby || manualPause) return toast("请先连接演示电池");
    const label = ALERTS.find(a => a.id === id)?.name;
    set(s => s.binding ? log(addSample(s, sampleFor(s.binding, s.now + 1000, ALERT_FRAMES[id])), `回放${label}样本`) : s);
  }

  function locationTo(value: LocationAccess) {
    set(s => log({ ...s, location: value, settings: value !== "allowed" ? { ...s.settings, backgroundLocation: false } : s.settings, ride: s.ride && value !== "allowed" ? { ...s.ride, location: false, route: false } : s.ride }, value === "allowed" ? "演示定位：已允许" : "演示定位：未允许"));
  }

  function startRide() {
    if (!binding) return toast("请先绑定演示电池"), false;
    if (status !== "ready") return toast("请先连接演示电池"), false;
    if (charging) return toast("请先结束充电回放"), false;
    if (!settings.rideRecording) return toast("请先在设置中开启骑行记录"), false;
    set(s => log({ ...s, ride: { start: s.now, seconds: 0, location: s.location === "allowed", route: s.location === "allowed" && s.settings.route } }, "开始骑行"));
    return true;
  }

  function progressRide() {
    if (status !== "ready") return toast("请先恢复蓝牙连接");
    set(s => {
      if (!s.ride || !s.binding || s.status !== "ready") return s;
      const next = { ...s.ride, seconds: s.ride.seconds + 180 };
      const frames = rideSamples(s.now - s.ride.seconds * 1000, s.ride.seconds, next.seconds);
      return { ...addElectricalReplay(s, s.binding, frames, "discharge"), ride: next };
    });
  }

  function finishRide(ending: Ride["ending"] = "manual") {
    set(s => {
      if (!s.ride || !s.binding) return s;
      const result = rideResult(s.binding, s.ride, ending);
      if (!result.seconds) return log({ ...s, ride: null }, "结束未产生里程的骑行");
      const last = s.latest[s.binding];
      const updated = s.status === "ready" && last?.regeneration
        ? addSample(s, { ...last, at: s.now + 1000, amps: 0, regeneration: false }) : s;
      return log({ ...updated, ride: null, rides: [result, ...s.rides] }, ending === "auto" ? "达到停车条件，自动结算骑行" : "手动结束并结算骑行");
    });
  }

  function park(chargingStationary = false) {
    if (!settings.autoStop || settings.stopPower <= 0) {
      toast("当前未开启停车自动结束，请手动结束");
      return false;
    }
    if (!ride || !(ride.seconds || ride.recovery?.seconds)) {
      toast("先回放一段骑行，再演示停车结算");
      return false;
    }
    const watts = chargingStationary ? PLUGGED_WATTS : PARKED_WATTS;
    if (!parkingOutcome({ watts, limit: settings.stopPower, seconds: settings.stopTime, required: settings.stopTime, charging: chargingStationary, stationary: ride.location ? true : null })) {
      toast(chargingStationary ? "定位不可用，无法确认充电时车辆静止" : `停车回放为 ${watts} W，未低于 ${settings.stopPower} W`);
      return false;
    }
    finishRide("auto");
    toast(chargingStationary ? "已识别充电稳定且位置静止，自动结束" : `已模拟停车 ${settings.stopTime} 秒，自动结束`);
    return true;
  }

  /** 方法描述：回放一次骑行刹车，将回充量累计到当前骑行。
   * @return 无返回值
   */
  function recover() {
    if (!ride || charging || status !== "ready") return toast("请先连接电池并开始骑行");
    set(s => {
      if (!s.ride || !s.binding || s.charging || s.status !== "ready") return s;
      const previous = s.ride.recovery ?? { ah: 0, wh: 0, seconds: 0 };
      const volts = s.latest[s.binding].volts;
      const frames = [0, BRAKE_SECONDS / 2, BRAKE_SECONDS].map(seconds => ({
        at: s.now + seconds * 1000, amps: BRAKE_AMPS, volts, regeneration: true,
      }));
      const energy = regenerationEnergy(frames);
      const updated = addElectricalReplay(s, s.binding, frames, "charge");
      const recovery = { ah: previous.ah + energy.ah, wh: previous.wh + energy.wh, seconds: previous.seconds + BRAKE_SECONDS };
      return log({ ...updated, ride: { ...s.ride, recovery } }, `刹车回收 ${number(energy.wh, 2)} Wh · ${number(energy.ah, 3)} Ah`);
    });
  }

  function brake() {
    if (charging) return toast("正在回放持续充电，请先结束");
    if (ride) return recover();
    const result = chargeOutcome(12, true, true);
    if (result.phase === "ignored") set(s => log({ ...s, chargingMessage: "已忽略 12 秒刹车回流，没有新增充电记录" }, "短时回流已过滤"));
  }

  function startCharge() {
    if (!binding) return toast("请先绑定演示电池");
    if (status !== "ready") return toast("请先连接演示电池");
    if (ride) return toast("请先结束骑行回放");
    set(s => {
      if (!s.binding) return s;
      return {
        ...log(addSample(s, sampleFor(s.binding, s.now + 1000, { amps: 12, soc: s.latest[s.binding]?.soc })), "识别到充电候选"),
        charging: { start: s.now + 1000, seconds: 0 }, chargingMessage: "",
      };
    });
  }

  function advanceCharge(seconds: number) {
    if (status !== "ready") return toast("请先恢复蓝牙连接");
    set(s => {
      if (!s.charging || !s.binding) return s;
      const next = { ...s.charging, seconds: s.charging.seconds + seconds };
      const frames = chargeSamples(s.now - s.charging.seconds * 1000, s.charging.seconds, next.seconds);
      return { ...addElectricalReplay(s, s.binding, frames, "charge"), charging: next };
    });
  }

  function finishCharge() {
    set(s => {
      if (!s.charging || !s.binding) return s;
      const { start, seconds } = s.charging;
      const result = chargeOutcome(seconds, false, true);
      const saved = result.phase === "saved";
      const message = saved ? `已保存充电记录 · 充入 ${number(result.ah, 2)} Ah` : "未满 3 分钟，没有新增充电记录";
      const updated = s.status === "ready" ? addSample(s, sampleFor(s.binding, s.now + 1000, { amps: 0, soc: s.latest[s.binding]?.soc })) : s;
      return log({ ...updated,
        charging: null, chargingMessage: message,
        charges: saved ? [{ start, seconds, end: start + seconds * 1000, ah: result.ah, device: s.binding }, ...s.charges] : s.charges,
      }, message);
    });
  }

  function exportLog() {
    const payload = state.trace.map(line => `${clock(line.at)}  ${line.text}`).join("\n");
    return "电池监测 · 脱敏演示日志\n不含设备序列号、精确位置或设备标识\n\n" + payload;
  }

  const activeRide = ride && binding ? rideResult(binding, ride) : null;
  const activeSpeed = ride?.seconds && ride.location ? REPLAY_SPEED : null;
  const hasDetails = !!(current && state.details[current.device]);
  const points = binding ? (state.history[binding] ?? []) : [];
  const records = binding ? state.rides.filter(x => x.device === binding) : [];
  const charges = binding ? state.charges.filter(x => x.device === binding) : [];
  const activity = binding ? state.activity.filter(x => x.device === binding) : [];
  return {
    binding, status, settings, location, ride, activeRide, activeSpeed, current, hasDetails, points, nearby, manualPause, connectedOnce,
    records, charges, charging, chargingMessage, activity, banner,
    change, restore, link, disconnect, setNearby, sync, broadcast, showAlert, showLow: () => showAlert("lowSoc"), locationTo, startRide, progressRide, finishRide, park,
    recover, brake, startCharge, advanceCharge, finishCharge, exportLog, voice, toast,
    alertName: (event: AlertEvent) => ALERTS.find(a => a.id === event.id)?.name ?? event.id,
  };
}
