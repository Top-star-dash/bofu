import { createHmac } from "crypto";

const HOST = "smsv3.bj.baidubce.com";
const PATH = "/api/v3/sendSms";

function hmacSha256Hex(key: string | Buffer, content: string) {
  return createHmac("sha256", key).update(content, "utf8").digest("hex");
}

/** 百度云 BCE Auth v1 签名 */
function buildAuthorization(
  accessKeyId: string,
  secretAccessKey: string,
  method: string,
  path: string,
  headers: Record<string, string>,
) {
  const timestamp = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const expirationInSeconds = 1800;
  const authStringPrefix = `bce-auth-v1/${accessKeyId}/${timestamp}/${expirationInSeconds}`;
  const signingKey = hmacSha256Hex(secretAccessKey, authStringPrefix);

  const canonicalHeaders = Object.keys(headers)
    .map((key) => key.toLowerCase())
    .sort()
    .map(
      (key) =>
        `${encodeURIComponent(key)}:${encodeURIComponent(headers[key].trim())}`,
    )
    .join("\n");
  const signedHeaders = Object.keys(headers)
    .map((key) => key.toLowerCase())
    .sort()
    .join(";");

  const canonicalRequest = [
    method.toUpperCase(),
    path,
    "",
    canonicalHeaders,
  ].join("\n");

  const signature = hmacSha256Hex(signingKey, canonicalRequest);
  return `${authStringPrefix}/${signedHeaders}/${signature}`;
}

export async function sendBaiduSms(phone: string, code: string) {
  const accessKeyId = process.env.BAIDU_SMS_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.BAIDU_SMS_SECRET_ACCESS_KEY?.trim();
  const signatureId = process.env.BAIDU_SMS_SIGNATURE_ID?.trim();
  const template =
    process.env.BAIDU_SMS_TEMPLATE_ID?.trim() || "sms-tmpl-rrrCBf64179";

  if (!accessKeyId || !secretAccessKey) {
    throw new Error("百度云短信未配置 AccessKey");
  }
  if (!signatureId) {
    throw new Error("百度云短信未配置签名 ID（BAIDU_SMS_SIGNATURE_ID）");
  }

  const body = JSON.stringify({
    mobile: phone,
    template,
    signatureId,
    contentVar: { SMSvCode: code },
  });

  const xBceDate = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const contentType = "application/json; charset=utf-8";
  const signHeaders = {
    Host: HOST,
    "Content-Type": contentType,
    "x-bce-date": xBceDate,
  };
  const authorization = buildAuthorization(
    accessKeyId,
    secretAccessKey,
    "POST",
    PATH,
    signHeaders,
  );

  const response = await fetch(`https://${HOST}${PATH}`, {
    method: "POST",
    headers: {
      Host: HOST,
      "Content-Type": contentType,
      "x-bce-date": xBceDate,
      Authorization: authorization,
    },
    body,
  });

  const data = (await response.json().catch(() => ({}))) as {
    code?: string | number;
    message?: string;
  };

  const codeStr = data.code == null ? "" : String(data.code);
  const okCodes = new Set(["", "1000", "OK", "0"]);
  if (!response.ok || (codeStr && !okCodes.has(codeStr))) {
    throw new Error(
      data.message || `百度云短信发送失败（HTTP ${response.status}）`,
    );
  }
}
