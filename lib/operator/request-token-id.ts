import { AppError } from "@/lib/http/errors";
import { isUuid } from "@/lib/validation/uuid";

export function requestTokenId(request: Request) {
  const values = new URL(request.url).searchParams.getAll("tokenId");
  if (values.length !== 1 || !isUuid(values[0])) {
    throw new AppError(400, "BAD_REQUEST", "请返回租户列表选择一个有效的客户端令牌");
  }
  return values[0];
}
