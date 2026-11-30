import Dysmsapi20170525, {
  SendSmsRequest,
} from "@alicloud/dysmsapi20170525";
import { Config } from "@alicloud/openapi-client";

function createClient() {
  const accessKeyId = process.env.ALIYUN_SMS_ACCESS_KEY_ID?.trim();
  const accessKeySecret = process.env.ALIYUN_SMS_ACCESS_KEY_SECRET?.trim();
  if (!accessKeyId || !accessKeySecret) {
    throw new Error("阿里云短信未配置 AccessKey");
  }
  return new Dysmsapi20170525(
    new Config({
      accessKeyId,
      accessKeySecret,
      endpoint: "dysmsapi.aliyuncs.com",
    }),
  );
}

export async function sendAliyunSms(phone: string, code: string) {
  const signName =
    process.env.ALIYUN_SMS_SIGN_NAME?.trim() || "锐翔科技";
  const templateCode =
    process.env.ALIYUN_SMS_TEMPLATE_CODE?.trim() || "SMS_317035268";

  const client = createClient();
  const response = await client.sendSms(
    new SendSmsRequest({
      phoneNumbers: phone,
      signName,
      templateCode,
      templateParam: JSON.stringify({ code }),
    }),
  );

  const body = response.body;
  if (!body || body.code !== "OK") {
    throw new Error(body?.message || "阿里云短信发送失败");
  }
}
