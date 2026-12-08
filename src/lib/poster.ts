/**
 * 活动海报弹窗的展示频次判定。
 * 服务端（bootstrap 下发提示）与客户端（H5 首屏决定是否弹）共用同一套规则，
 * 避免两边口径不一致。
 */
export type PosterFrequency = "ALWAYS" | "INTERVAL" | "ONCE";

export const POSTER_FREQUENCY_OPTIONS: Array<{
  value: PosterFrequency;
  label: string;
  hint: string;
}> = [
  {
    value: "ALWAYS",
    label: "每次进入都展示",
    hint: "刷新或重新进入都会弹一次，活动预热期常用",
  },
  {
    value: "INTERVAL",
    label: "间隔若干小时再展示",
    hint: "距上次展示未超过设定小时数则不再弹；间隔填 0 等同每次进入",
  },
  {
    value: "ONCE",
    label: "每个客户仅展示一次",
    hint: "按客户账号记录，换手机、清缓存都不会再弹",
  },
];

export function normalizePosterFrequency(
  value: string | null | undefined,
): PosterFrequency {
  return value === "ALWAYS" || value === "ONCE" ? value : "INTERVAL";
}

export function posterFrequencyLabel(value: string | null | undefined) {
  const key = normalizePosterFrequency(value);
  return (
    POSTER_FREQUENCY_OPTIONS.find((item) => item.value === key)?.label ?? key
  );
}

/** 自动关闭秒数收敛到 1-60，缺省 5 秒 */
export function clampPosterSeconds(value: number | null | undefined) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 5;
  return Math.min(60, Math.max(1, Math.round(n)));
}

/**
 * 是否需要展示海报。
 * - ALWAYS：总是展示
 * - ONCE：该客户从未展示过
 * - INTERVAL：从未展示过，或距上次展示已超过 suppressHours 小时（0 视为每次）
 */
export function decidePosterShow(params: {
  frequency: string | null | undefined;
  suppressHours: number | null | undefined;
  lastShownAt?: Date | number | null;
  now?: number;
}): boolean {
  const mode = normalizePosterFrequency(params.frequency);
  if (mode === "ALWAYS") return true;

  const last =
    params.lastShownAt instanceof Date
      ? params.lastShownAt.getTime()
      : typeof params.lastShownAt === "number"
        ? params.lastShownAt
        : 0;
  if (!last) return true;
  if (mode === "ONCE") return false;

  const hours = Number(params.suppressHours ?? 0);
  if (!Number.isFinite(hours) || hours <= 0) return true;
  const now = params.now ?? Date.now();
  return now - last >= hours * 3_600_000;
}
