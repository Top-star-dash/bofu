import { prisma } from "@/lib/db";

export type StatsRange = { start?: Date | null; end?: Date | null };

export type FunnelRow = {
  consultantId: string;
  name: string;
  teamName: string | null;
  shareCode: string;
  customers: number;
  leads: number;
  draws: number;
  wins: number;
  redeemed: number;
};

export type StatsOverview = {
  customers: number;
  leads: number;
  draws: number;
  winners: number;
  redeemed: number;
  assists: number;
  conversion: number;
};

/** 解析后台筛选的日期区间（北京时间，起始含当天 0 点、截止含当天 23:59） */
export function parseRange(from?: string | null, to?: string | null): StatsRange {
  const start = from?.trim() ? new Date(`${from.trim()}T00:00:00+08:00`) : null;
  const end = to?.trim() ? new Date(`${to.trim()}T23:59:59.999+08:00`) : null;
  return { start, end };
}

function createdAtFilter(range: StatsRange) {
  if (!range.start && !range.end) return undefined;
  return {
    ...(range.start ? { gte: range.start } : {}),
    ...(range.end ? { lte: range.end } : {}),
  };
}

export async function getConsultantFunnel(
  activityId: string,
  range: StatsRange,
): Promise<FunnelRow[]> {
  const createdAt = createdAtFilter(range);

  const [consultants, customers, leads, draws] = await Promise.all([
    prisma.consultant.findMany({
      where: { activityId },
      orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      select: { id: true, name: true, teamName: true, shareCode: true },
    }),
    prisma.customer.findMany({
      where: { activityId, ...(createdAt ? { createdAt } : {}) },
      select: { id: true, consultantId: true },
    }),
    prisma.lead.findMany({
      where: { activityId, ...(createdAt ? { createdAt } : {}) },
      select: { id: true, customerId: true, consultantId: true },
    }),
    prisma.drawRecord.findMany({
      where: { activityId, ...(createdAt ? { createdAt } : {}) },
      select: { id: true, customerId: true, isWin: true, redeemStatus: true },
    }),
  ]);

  const customerOwner = new Map<string, string | null>();
  for (const customer of customers) {
    customerOwner.set(customer.id, customer.consultantId);
  }

  const buckets = new Map<string, FunnelRow>();
  for (const consultant of consultants) {
    buckets.set(consultant.id, {
      consultantId: consultant.id,
      name: consultant.name,
      teamName: consultant.teamName,
      shareCode: consultant.shareCode,
      customers: 0,
      leads: 0,
      draws: 0,
      wins: 0,
      redeemed: 0,
    });
  }

  const unassignedKey = "__unassigned__";
  const bucketOf = (consultantId: string | null | undefined) => {
    const key = consultantId || unassignedKey;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        consultantId: key,
        name: "未归属",
        teamName: null,
        shareCode: "-",
        customers: 0,
        leads: 0,
        draws: 0,
        wins: 0,
        redeemed: 0,
      };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (const customer of customers) {
    bucketOf(customer.consultantId).customers += 1;
  }
  for (const lead of leads) {
    bucketOf(lead.consultantId ?? customerOwner.get(lead.customerId)).leads += 1;
  }
  for (const draw of draws) {
    const bucket = bucketOf(customerOwner.get(draw.customerId));
    bucket.draws += 1;
    if (draw.isWin) bucket.wins += 1;
    if (draw.redeemStatus === "REDEEMED") bucket.redeemed += 1;
  }

  const rows = [...buckets.values()].filter(
    (row) =>
      row.consultantId !== unassignedKey || row.customers + row.leads + row.draws > 0,
  );

  return rows;
}

export async function getStatsSummary(
  activityId: string,
  range: StatsRange,
): Promise<{ overview: StatsOverview; rows: FunnelRow[]; assists: number }> {
  const createdAt = createdAtFilter(range);

  const [customers, leads, draws, winners, redeemed, assists] = await Promise.all([
    prisma.customer.count({
      where: { activityId, ...(createdAt ? { createdAt } : {}) },
    }),
    prisma.lead.count({
      where: { activityId, ...(createdAt ? { createdAt } : {}) },
    }),
    prisma.drawRecord.count({
      where: { activityId, ...(createdAt ? { createdAt } : {}) },
    }),
    prisma.drawRecord.count({
      where: { activityId, isWin: true, ...(createdAt ? { createdAt } : {}) },
    }),
    prisma.drawRecord.count({
      where: {
        activityId,
        redeemStatus: "REDEEMED",
        ...(createdAt ? { createdAt } : {}),
      },
    }),
    prisma.assistRecord.count({
      where: { valid: true, ...(createdAt ? { createdAt } : {}) },
    }),
  ]);

  const rows = await getConsultantFunnel(activityId, range);

  return {
    overview: {
      customers,
      leads,
      draws,
      winners,
      redeemed,
      assists,
      conversion: customers ? Math.round((leads / customers) * 1000) / 10 : 0,
    },
    rows,
    assists,
  };
}

/** 按客户去重统计参与过抽奖的人数（区别于抽奖次数） */
export async function getDrawParticipantCount(activityId: string): Promise<number> {
  return prisma.customer.count({
    where: { activityId, drawRecords: { some: {} } },
  });
}

export type PrizeProgressRow = {
  key: string;
  prizeId: string | null;
  level: string;
  name: string;
  stock: number;
  won: number;
  redeemed: number;
  /** 已抽中 / 库存，单位 % */
  progress: number;
  /** 已核销 / 已抽中，单位 % */
  redeemRate: number;
};

/** 按奖品统计已抽中 / 已核销进度（活动开始至今） */
export async function getPrizeProgress(
  activityId: string,
): Promise<PrizeProgressRow[]> {
  const [prizes, records] = await Promise.all([
    prisma.prize.findMany({
      where: { activityId },
      orderBy: { sortOrder: "asc" },
      select: { id: true, name: true, level: true, stock: true },
    }),
    prisma.drawRecord.findMany({
      where: { activityId, isWin: true },
      select: {
        prizeId: true,
        prizeName: true,
        prizeLevel: true,
        redeemStatus: true,
      },
    }),
  ]);

  const prizeIds = new Set(prizes.map((prize) => prize.id));
  const buckets = new Map<string, PrizeProgressRow>();
  for (const prize of prizes) {
    buckets.set(prize.id, {
      key: prize.id,
      prizeId: prize.id,
      level: prize.level,
      name: prize.name,
      stock: prize.stock,
      won: 0,
      redeemed: 0,
      progress: 0,
      redeemRate: 0,
    });
  }

  const round1 = (value: number) => Math.round(value * 1000) / 10;
  for (const record of records) {
    // 奖品被删除后 prizeId 置空，按名称归档，避免历史中奖记录丢失
    const key =
      record.prizeId && prizeIds.has(record.prizeId)
        ? record.prizeId
        : `name:${record.prizeName}`;
    let row = buckets.get(key);
    if (!row) {
      row = {
        key,
        prizeId: null,
        level: record.prizeLevel,
        name: record.prizeName,
        stock: 0,
        won: 0,
        redeemed: 0,
        progress: 0,
        redeemRate: 0,
      };
      buckets.set(key, row);
    }
    row.won += 1;
    if (record.redeemStatus === "REDEEMED") row.redeemed += 1;
  }

  return [...buckets.values()]
    .map((row) => ({
      ...row,
      progress: row.stock > 0 ? round1(row.won / row.stock) : 0,
      redeemRate: row.won > 0 ? round1(row.redeemed / row.won) : 0,
    }))
    .sort((a, b) => b.won - a.won);
}

/** 北京时间当天 0 点 */
export function shanghaiDayStart(now = new Date()) {
  const offsetMs = 8 * 60 * 60 * 1000;
  const local = now.getTime() + offsetMs;
  return new Date(Math.floor(local / 86_400_000) * 86_400_000 - offsetMs);
}

/** 北京时间日期键 YYYY-MM-DD */
export function shanghaiDayKey(date: Date) {
  return new Date(date.getTime() + 8 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

export type DailyPoint = {
  date: string;
  customers: number;
  leads: number;
  draws: number;
  wins: number;
  redeemed: number;
};

export type RangeDigest = {
  start: string;
  end: string;
  overview: StatsOverview;
  daily: DailyPoint[];
};

/** 按时间范围（含首尾）统计，并按天拆分，用于观察流量变化 */
export async function getRangeDigest(
  activityId: string,
  start: Date,
  end: Date,
): Promise<RangeDigest> {
  const createdAt = { gte: start, lte: end };

  const [customers, leads, draws, assists] = await Promise.all([
    prisma.customer.findMany({
      where: { activityId, createdAt },
      select: { createdAt: true },
    }),
    prisma.lead.findMany({
      where: { activityId, createdAt },
      select: { createdAt: true },
    }),
    prisma.drawRecord.findMany({
      where: { activityId, createdAt },
      select: { createdAt: true, isWin: true, redeemStatus: true },
    }),
    prisma.assistRecord.count({ where: { valid: true, createdAt } }),
  ]);

  const buckets = new Map<string, DailyPoint>();
  const dayCount = Math.max(
    1,
    Math.round((shanghaiDayStart(end).getTime() - shanghaiDayStart(start).getTime()) / 86_400_000) + 1,
  );
  const firstDay = shanghaiDayStart(start).getTime();
  for (let i = 0; i < dayCount; i += 1) {
    const key = shanghaiDayKey(new Date(firstDay + i * 86_400_000));
    buckets.set(key, {
      date: key,
      customers: 0,
      leads: 0,
      draws: 0,
      wins: 0,
      redeemed: 0,
    });
  }

  const bucketOf = (date: Date) => {
    const key = shanghaiDayKey(date);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { date: key, customers: 0, leads: 0, draws: 0, wins: 0, redeemed: 0 };
      buckets.set(key, bucket);
    }
    return bucket;
  };

  for (const customer of customers) bucketOf(customer.createdAt).customers += 1;
  for (const lead of leads) bucketOf(lead.createdAt).leads += 1;
  for (const draw of draws) {
    const bucket = bucketOf(draw.createdAt);
    bucket.draws += 1;
    if (draw.isWin) bucket.wins += 1;
    if (draw.redeemStatus === "REDEEMED") bucket.redeemed += 1;
  }

  const daily = [...buckets.values()].sort((a, b) => (a.date < b.date ? -1 : 1));

  const overview: StatsOverview = {
    customers: customers.length,
    leads: leads.length,
    draws: draws.length,
    winners: draws.filter((draw) => draw.isWin).length,
    redeemed: draws.filter((draw) => draw.redeemStatus === "REDEEMED").length,
    assists,
    conversion: customers.length
      ? Math.round((leads.length / customers.length) * 1000) / 10
      : 0,
  };

  return {
    start: shanghaiDayKey(start),
    end: shanghaiDayKey(end),
    overview,
    daily,
  };
}

export type StockWarning = {  id: string;
  name: string;
  level: string;
  stock: number;
  remainStock: number;
  ratio: number;
};

/** G.6 库存预警：剩余不足 20% 或已发完的奖品 */
export async function getStockWarnings(activityId: string): Promise<StockWarning[]> {
  const prizes = await prisma.prize.findMany({
    where: { activityId, enabled: true, isFallback: false, deletedAt: null },
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true, level: true, stock: true, remainStock: true },
  });

  return prizes
    .map((prize) => ({
      ...prize,
      ratio: prize.stock > 0 ? prize.remainStock / prize.stock : 0,
    }))
    .filter((prize) => prize.remainStock <= 0 || prize.ratio <= 0.2)
    .sort((a, b) => a.ratio - b.ratio);
}
