export type ActivityClient = {
  id: string;
  /** 后台富文本，可含换行等 HTML */
  title: string;
  /** 后台富文本 */
  subtitle: string | null;
  status: string;
  startAt: string;
  endAt: string;
  timeDisplaySource: "TEXT" | "IMAGE";
  timeDisplayText: string | null;
  timeDisplayImageUrl: string | null;
  redeemDeadline: string;
  phone: string;
  address: string;
  mapUrl: string | null;
  mapLinks: Array<{ name: string; url: string }>;
  externalUrl: string | null;
  shareTitle: string | null;
  shareDesc: string | null;
  shareCoverUrl: string | null;
  posterUrl: string | null;
  /** 距上次访问未超过该小时数则不再弹海报；0=每次都弹 */
  posterSuppressHours: number;
  /** 海报弹窗自动关闭秒数 */
  posterAutoCloseSec: number;
  /** ALWAYS=每次进入 / INTERVAL=间隔若干小时 / ONCE=每个客户仅一次 */
  posterFrequency: "ALWAYS" | "INTERVAL" | "ONCE";
  backgroundUrl: string | null;
  wheelImageUrl: string | null;
  logoUrl: string | null;
  logoSubUrl: string | null;
  rulesHtml: string | null;
  rulesDetailHtml: string | null;
  rulesColor: string | null;
  firstDrawChance: number;
  assistChance: number;
  assistMaxExtra: number;
  dailyDrawLimit: number;
  totalDrawLimit: number;
  exposureCount: number;
  participateCount: number;
  notices: Array<{
    id: string;
    source: "TEXT" | "IMAGE";
    content: string;
    imageUrl: string | null;
  }>;
  prizes: Array<{
    id: string;
    level: string;
    name: string;
    imageUrl: string | null;
    stock: number;
    remainStock: number;
    description: string | null;
  }>;
  propertyAssets: Array<{
    id: string;
    title: string | null;
    subtitle: string | null;
    imageUrl: string;
  }>;
  highlightAssets: Array<{
    id: string;
    title: string | null;
    subtitle: string | null;
    imageUrl: string;
  }>;
  consultant: {
    id: string;
    name: string;
    phone: string;
    title: string;
    avatarUrl: string | null;
    qrcodeUrl: string | null;
    intro: string | null;
    message: string | null;
    shareCode: string;
  } | null;
};

export type CustomerClient = {
  id: string;
  drawChance: number;
  assistGained: number;
  hasLead: boolean;
  prizes: Array<{
    id: string;
    prizeName: string;
    prizeLevel: string;
    imageUrl: string | null;
    description: string | null;
    isWin: boolean;
    redeemStatus: string;
    createdAt: string;
    redeemCode: string;
  }>;
};

export type ModalKind =
  | "auth"
  | "lead"
  | "rules"
  | "prizes"
  | "drawResult"
  | "help"
  | "consultant"
  | "maps"
  | "shareDisabled"
  | null;

export type PrizeRecordClient = {
  id: string;
  prizeName: string;
  prizeLevel: string;
  imageUrl: string | null;
  description: string | null;
  /** 奖品已被后台删除：不再展示图片与说明，提示联系主办方 */
  prizeDeleted?: boolean;
  isWin: boolean;
  redeemStatus: string;
  createdAt: string;
  redeemCode: string;
};
