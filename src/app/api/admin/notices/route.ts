import { NextResponse } from "next/server";
import { z } from "zod";
import { guardApi } from "@/lib/admin-guard";
import { getCurrentActivity } from "@/lib/activity";
import { prisma } from "@/lib/db";
import { writeOperationLog } from "@/lib/auth";

async function resolveActivityId(input?: string) {
  if (input) return input;
  const activity = await getCurrentActivity();
  return activity?.id ?? null;
}

const noticeBody = z
  .object({
    activityId: z.string().optional(),
    source: z.enum(["TEXT", "IMAGE"]).default("TEXT"),
    content: z.string().trim().max(200).optional(),
    imageUrl: z.string().trim().max(500).optional().nullable(),
    sortOrder: z.number().int().min(0).max(999).default(0),
    enabled: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.source === "TEXT") {
      if (!data.content?.trim()) {
        ctx.addIssue({
          code: "custom",
          message: "请填写公告文字",
          path: ["content"],
        });
      }
    } else if (!data.imageUrl?.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "请上传公告图片",
        path: ["imageUrl"],
      });
    }
  });

function normalizeNotice(data: z.infer<typeof noticeBody>) {
  if (data.source === "IMAGE") {
    return {
      source: "IMAGE" as const,
      content: data.content?.trim() || "",
      imageUrl: data.imageUrl!.trim(),
      sortOrder: data.sortOrder,
      enabled: data.enabled,
    };
  }
  return {
    source: "TEXT" as const,
    content: data.content!.trim(),
    imageUrl: null,
    sortOrder: data.sortOrder,
    enabled: data.enabled,
  };
}

export async function POST(request: Request) {
  const guard = await guardApi("activity");
  if (guard.error) return guard.error;

  const parsed = noticeBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message =
      parsed.error.issues[0]?.message || "公告内容不正确";
    return NextResponse.json({ message }, { status: 400 });
  }

  const activityId = await resolveActivityId(parsed.data.activityId);
  if (!activityId) {
    return NextResponse.json({ message: "活动未配置" }, { status: 404 });
  }

  const payload = normalizeNotice(parsed.data);
  const notice = await prisma.activityNotice.create({
    data: {
      activityId,
      ...payload,
    },
  });

  await writeOperationLog(
    guard.session.sub,
    "notice.create",
    notice.source === "IMAGE"
      ? `图片 ${notice.imageUrl}`
      : notice.content,
  );
  return NextResponse.json({
    ok: true,
    id: notice.id,
    source: notice.source,
    content: notice.content,
    imageUrl: notice.imageUrl,
  });
}

const patchSchema = z
  .object({
    id: z.string().min(1),
    source: z.enum(["TEXT", "IMAGE"]).optional(),
    content: z.string().trim().max(200).optional(),
    imageUrl: z.string().trim().max(500).optional().nullable(),
    sortOrder: z.number().int().min(0).max(999).optional(),
    enabled: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.source === "TEXT" && data.content !== undefined && !data.content.trim()) {
      ctx.addIssue({
        code: "custom",
        message: "请填写公告文字",
        path: ["content"],
      });
    }
    if (
      data.source === "IMAGE" &&
      data.imageUrl !== undefined &&
      !data.imageUrl?.trim()
    ) {
      ctx.addIssue({
        code: "custom",
        message: "请上传公告图片",
        path: ["imageUrl"],
      });
    }
  });

export async function PATCH(request: Request) {
  const guard = await guardApi("activity");
  if (guard.error) return guard.error;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message || "参数不正确";
    return NextResponse.json({ message }, { status: 400 });
  }

  const { id, ...rest } = parsed.data;
  const existing = await prisma.activityNotice.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ message: "公告不存在" }, { status: 404 });
  }

  const source = rest.source ?? existing.source;
  const content =
    rest.content !== undefined ? rest.content.trim() : existing.content;
  const imageUrl =
    rest.imageUrl !== undefined
      ? rest.imageUrl?.trim() || null
      : existing.imageUrl;

  if (source === "TEXT" && !content) {
    return NextResponse.json({ message: "请填写公告文字" }, { status: 400 });
  }
  if (source === "IMAGE" && !imageUrl) {
    return NextResponse.json({ message: "请上传公告图片" }, { status: 400 });
  }

  const notice = await prisma.activityNotice.update({
    where: { id },
    data: {
      source,
      content: source === "TEXT" ? content : content || "",
      imageUrl: source === "IMAGE" ? imageUrl : null,
      ...(rest.sortOrder !== undefined ? { sortOrder: rest.sortOrder } : {}),
      ...(rest.enabled !== undefined ? { enabled: rest.enabled } : {}),
    },
  });
  await writeOperationLog(
    guard.session.sub,
    "notice.update",
    notice.source === "IMAGE"
      ? `图片 ${notice.imageUrl}`
      : notice.content,
  );
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const guard = await guardApi("activity");
  if (guard.error) return guard.error;

  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) {
    return NextResponse.json({ message: "缺少公告 id" }, { status: 400 });
  }

  await prisma.activityNotice.delete({ where: { id } });
  await writeOperationLog(guard.session.sub, "notice.delete", id);
  return NextResponse.json({ ok: true });
}
