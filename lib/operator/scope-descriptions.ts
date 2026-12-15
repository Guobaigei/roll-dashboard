const descriptions = new Map([
  ["tenant-config:read", "查看租户列表和配置"],
  ["tenant-config:write", "修改租户名称、BOSS 绑定和同步参数"],
  ["brand-config:read", "查看已同步的品牌、门店和岗位"],
  ["brand-sync:read", "查看同步记录"],
  ["brand-sync:write", "手动同步品牌、门店和岗位"],
  ["reply-policy:read", "查看回复策略"],
  ["reply-policy:write", "保存或重置回复策略"],
  ["reply-policy:validate", "校验回复策略草稿"],
  ["reply-policy:preview", "预览回复并批量评估策略"],
  ["reply-policy:judge", "使用模型评审回复效果"],
]);

export function describeScope(scope: string) {
  return descriptions.get(scope) ?? "暂无权限说明";
}
