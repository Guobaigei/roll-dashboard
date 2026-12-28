"use client";

import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Ticket,
  UserCheck,
  Users,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleBadge } from "@/components/console/ui/ConsoleFeedback";
import { consoleToast } from "@/components/console/ui/ConsoleToast";
import {
  type ConsoleOnboardingSummary,
  markOnboardingCompletedInBrowser,
} from "@/lib/console/onboarding";
import { consoleTenantPageUrl } from "@/lib/console/tenant-links";
import { readApiError } from "@/lib/http/read-api-error";

const CLI_INSTALL_COMMAND = "curl -fsSL https://roll.duliday.com/install | sh";
const CLI_ENROLL_COMMAND =
  "roll login && roll companion enroll --workspace /path/to/your/workspace";

type FlowStep = {
  id: string;
  label: string;
  detail: string;
  state: "done" | "pending" | "optional";
  icon: typeof UserCheck;
};

type OnboardingCardItem = {
  id: string;
  title: string;
  description: string;
  done: boolean;
  optional?: boolean;
  badgeText?: string;
  kind: "device_inline" | "request_tenant" | "link";
  href?: string;
  actionLabel?: string;
};

function buildGreetingSubtitle(summary: ConsoleOnboardingSummary): string {
  const { role, tenants, devices, sessions, admin } = summary;
  const deviceReady = devices.pairedCount > 0 || sessions.hasCliOrDesktop;

  if (role === "admin") {
    if (admin && admin.activeUserCount <= 1 && admin.activeInvitationCount === 0) {
      return "平台控制台已准备就绪。你可以从邀请首位团队成员并分配租户权限开始，让协作顺畅运转起来。";
    }
    return "这里是你的快速就绪清单，按当前平台实时状态为你整理了最值得先做的几件事。";
  }

  if (tenants.grantedCount > 0 && tenants.firstTenant) {
    const suffix = tenants.grantedCount > 1 ? ` 等 ${tenants.grantedCount} 个` : "";
    return `你已获得「${tenants.firstTenant.displayName}」${suffix}招聘租户权限。按下面几步核对配置与回复策略，即可放心投入日常运营。`;
  }

  if (deviceReady) {
    return "你的统一账号与本机工作环境均已就绪，可以随时在工作台查看设备状态与登录会话。";
  }

  return "你的统一账号已激活。接下来只需连接一台常用电脑，Roll 就能在终端或桌面端安全替你执行任务。";
}

function buildFlowSteps(summary: ConsoleOnboardingSummary): FlowStep[] {
  const { role, user, devices, sessions, tenants, admin } = summary;
  const deviceReady = devices.pairedCount > 0 || sessions.hasCliOrDesktop;

  const deviceDetail =
    devices.pairedCount > 0
      ? `已绑定 ${devices.pairedCount} 台本机设备`
      : sessions.hasCliOrDesktop
        ? "已登录终端或桌面端"
        : devices.pendingCount > 0
          ? `${devices.pendingCount} 台待终端兑换`
          : "终端与桌面端共享此账号";

  let tenantState: FlowStep["state"] = "optional";
  let tenantDetail = "按需由管理员为你开通";
  if (tenants.grantedCount > 0) {
    tenantState = "done";
    tenantDetail = `已授权 ${tenants.grantedCount} 个业务租户`;
  } else if (role === "admin" && admin) {
    tenantState = admin.activeGrantCount > 0 ? "done" : "pending";
    tenantDetail =
      admin.activeGrantCount > 0
        ? `全平台 ${admin.activeGrantCount} 条生效授权`
        : "等待为成员分配租户权限";
  }

  return [
    {
      id: "account",
      label: "统一账号",
      detail: `已激活 · ${user.maskedIdentifier}`,
      state: "done",
      icon: UserCheck,
    },
    {
      id: "device",
      label: "本机终端与设备",
      detail: deviceDetail,
      state: deviceReady ? "done" : role === "user" ? "pending" : "optional",
      icon: Laptop,
    },
    {
      id: "tenants",
      label: role === "admin" ? "租户授权与业务" : "业务租户工作区",
      detail: tenantDetail,
      state: tenantState,
      icon: Building2,
    },
  ];
}

function buildActionCards(summary: ConsoleOnboardingSummary): OnboardingCardItem[] {
  const { role, user, tenants, devices, sessions, admin } = summary;
  const deviceReady = devices.pairedCount > 0 || sessions.hasCliOrDesktop;
  const cards: OnboardingCardItem[] = [];

  if (role === "admin") {
    const invitedTeam = Boolean(
      admin && (admin.activeUserCount > 1 || admin.activeInvitationCount > 0),
    );
    cards.push({
      id: "admin-invite",
      title: "邀请团队成员加入",
      description: admin
        ? `当前共有 ${admin.activeUserCount} 位活跃成员、${admin.activeInvitationCount} 个有效邀请码。签发受控邀请码并限定角色，避免无关转发。`
        : "签发受控邀请码并设定角色与有效期，把注册链接直接发给团队成员。",
      done: invitedTeam,
      badgeText: invitedTeam ? "已开启" : "第 1 步",
      kind: "link",
      href: "/console/admin/invitations",
      actionLabel: invitedTeam ? "管理邀请码" : "签发邀请码",
    });

    const hasGrants = Boolean(admin && admin.activeGrantCount > 0);
    cards.push({
      id: "admin-grants",
      title: "为成员开通租户访问权限",
      description:
        "授权后，成员在 Web 控制台、CLI 与桌面端均会自动签发短期访问凭证，无需再手工维护和分发静态密钥。",
      done: hasGrants,
      badgeText: hasGrants ? `${admin?.activeGrantCount ?? 0} 条生效` : "第 2 步",
      kind: "link",
      href: "/console/admin/grants",
      actionLabel: hasGrants ? "查看租户授权" : "配置租户授权",
    });

    if (admin && admin.pendingSetupUserCount > 0) {
      cards.push({
        id: "admin-pending-users",
        title: `协助 ${admin.pendingSetupUserCount} 位待激活成员设置密码`,
        description:
          "系统检测到存在尚未设密的历史迁移账号，可一键签发 7 天一次性激活链接私发给本人。",
        done: false,
        badgeText: "建议处理",
        kind: "link",
        href: "/console/admin/users?status=pending_setup",
        actionLabel: "查看待激活账号",
      });
    } else if (tenants.firstTenant) {
      cards.push({
        id: "admin-first-tenant",
        title: `进入「${tenants.firstTenant.displayName}」查看业务配置`,
        description: "你本人也拥有租户操作权限，可以直接检查品牌同步与智能回复策略。",
        done: true,
        optional: true,
        badgeText: "可用",
        kind: "link",
        href: consoleTenantPageUrl(tenants.firstTenant.tenantId),
        actionLabel: "打开租户配置",
      });
    } else {
      cards.push({
        id: "admin-device",
        title: "连接你的本机工作区",
        description: "如果你也会在终端或桌面端使用 Roll，顺手绑定本机即可随时远程查看在线状态。",
        done: deviceReady,
        optional: true,
        badgeText: deviceReady ? "已连接" : "可选",
        kind: "device_inline",
      });
    }

    return cards;
  }

  if (tenants.grantedCount > 0 && tenants.firstTenant) {
    cards.push({
      id: "operator-tenant-config",
      title: `核对「${tenants.firstTenant.displayName}」配置与 Boss 绑定`,
      description:
        "先确认默认品牌、品牌别名与 Boss 招聘账号绑定准确，确保后续同步回来的门店与职位数据无误。",
      done: false,
      badgeText: "推荐先看",
      kind: "link",
      href: consoleTenantPageUrl(tenants.firstTenant.tenantId),
      actionLabel: "查看基础配置",
    });

    if (tenants.canReadPolicy) {
      cards.push({
        id: "operator-reply-policy",
        title: `检查「${tenants.firstTenant.displayName}」回复策略与红线`,
        description:
          "回复策略决定了 AI 与候选人沟通时的语气、各阶段推进目标、严禁触碰的红线及转人工时机。",
        done: false,
        badgeText: "核心能力",
        kind: "link",
        href: consoleTenantPageUrl(tenants.firstTenant.tenantId, "reply-policy"),
        actionLabel: "查看回复策略",
      });
    }

    cards.push({
      id: "operator-device",
      title: "连接你的办公电脑（用于终端 / 桌面端协同）",
      description:
        "可选步骤。绑定本机后，可以在 Roll CLI 或桌面端免手工配密钥直接操作你的授权租户。",
      done: deviceReady,
      optional: true,
      badgeText: deviceReady ? "已连接" : "可选",
      kind: "device_inline",
    });

    return cards;
  }

  // Standard member without tenant grants
  cards.push({
    id: "user-device",
    title: "把你的电脑接入 Roll",
    description:
      "在终端运行下面一条命令完成登录与工作区绑定，连接成功后 AI Agent 就能安全协作处理本地任务。",
    done: deviceReady,
    badgeText: deviceReady ? "已连接" : "核心第一步",
    kind: "device_inline",
  });

  cards.push({
    id: "user-tenant-boundary",
    title: "需要管理招聘租户？",
    description:
      "普通成员账号默认可直接搭配终端与桌面端使用，暂未分配业务租户。如果你负责门店招聘运营，把下方账号信息发给管理员开通即可。",
    done: false,
    optional: true,
    badgeText: "按需开通",
    kind: "request_tenant",
  });

  if (!user.hasPhone || !user.hasEmail) {
    cards.push({
      id: "user-backup-identity",
      title: user.hasPhone ? "补充备用登录邮箱" : "绑定主登录手机号",
      description: "同时保留手机号与邮箱，切换电脑或需要验证身份时会更从容。",
      done: false,
      optional: true,
      badgeText: "可选",
      kind: "link",
      href: "/console/account",
      actionLabel: "前往账号设置",
    });
  }

  return cards;
}

export function ConsoleWelcomeGuide({
  initialSummary,
  isReturningVisit,
}: {
  initialSummary: ConsoleOnboardingSummary;
  isReturningVisit: boolean;
}) {
  const router = useRouter();
  const [summary, setSummary] = useState<ConsoleOnboardingSummary>(initialSummary);
  const [checking, setChecking] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showInstallHint, setShowInstallHint] = useState(false);
  const [expandOptionalDevice, setExpandOptionalDevice] = useState(
    initialSummary.role === "user" &&
      initialSummary.devices.pairedCount === 0 &&
      !initialSummary.sessions.hasCliOrDesktop,
  );

  useEffect(() => {
    if (!copiedKey) return;
    const timer = window.setTimeout(() => setCopiedKey(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedKey]);

  const flowSteps = buildFlowSteps(summary);
  const actionCards = buildActionCards(summary);
  const requiredCards = actionCards.filter((card) => !card.optional);
  const completedRequired = requiredCards.filter((card) => card.done).length;
  const allCoreDone = requiredCards.length > 0 && completedRequired === requiredCards.length;

  async function copyText(key: string, value: string, successLabel: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      consoleToast.success(successLabel);
    } catch {
      consoleToast.error("无法访问剪贴板，请手动选中复制");
    }
  }

  async function checkLatestStatus() {
    if (checking) return;
    setChecking(true);

    try {
      const response = await fetch("/api/console/onboarding", { cache: "no-store" });
      if (!response.ok) {
        throw new Error(await readApiError(response));
      }
      const next = (await response.json()) as ConsoleOnboardingSummary;
      const becameConnected =
        (next.devices.pairedCount > summary.devices.pairedCount ||
          (next.sessions.hasCliOrDesktop && !summary.sessions.hasCliOrDesktop)) &&
        summary.devices.pairedCount === 0;
      const gainedTenants = next.tenants.grantedCount > summary.tenants.grantedCount;

      setSummary(next);

      if (becameConnected) {
        consoleToast.success("检测到本机已成功连接 Roll！");
      } else if (gainedTenants) {
        consoleToast.success(`已检测到 ${next.tenants.grantedCount} 个可用租户权限`);
      } else {
        consoleToast.info("状态已刷新，暂未检测到新的设备连接", {
          description: "请在终端完成登录后再点一次检测。",
        });
      }
    } catch (error) {
      consoleToast.error(error instanceof Error ? error.message : "刷新状态失败");
    } finally {
      setChecking(false);
    }
  }

  function enterWorkspace(href = summary.defaultWorkspaceHref) {
    markOnboardingCompletedInBrowser(summary.user.id);
    router.push(href);
  }

  return (
    <section className="console-page console-welcome-page" aria-labelledby="console-welcome-title">
      <header className="console-welcome-hero">
        <div className="console-welcome-hero-copy">
          <div className="console-welcome-kicker">
            <Sparkles size={13} />
            <span>{isReturningVisit ? "快速上手 · 实时就绪状态" : "欢迎使用 Roll · 起步向导"}</span>
          </div>
          <h1 id="console-welcome-title">你好，{summary.user.displayName}</h1>
          <p>{buildGreetingSubtitle(summary)}</p>
        </div>

        <div className="console-welcome-hero-actions">
          <ConsoleButton
            onClick={() => enterWorkspace()}
            size="sm"
            variant={isReturningVisit ? "secondary" : "ghost"}
          >
            {isReturningVisit
              ? `返回${summary.defaultWorkspaceLabel}`
              : `跳过，进入${summary.defaultWorkspaceLabel}`}
            <ArrowRight size={14} />
          </ConsoleButton>
        </div>
      </header>

      {/* 3-node Mental Model Strip */}
      <ol aria-label="账号与工作区连接状态" className="console-flow-strip">
        {flowSteps.map((step, index) => {
          const Icon = step.icon;
          return (
            <li className="console-flow-step-wrap" key={step.id}>
              <div className="console-flow-node" data-state={step.state}>
                <span className="console-flow-icon">
                  {step.state === "done" ? <Check size={15} /> : <Icon size={15} />}
                </span>
                <div className="console-flow-meta">
                  <strong>{step.label}</strong>
                  <span>{step.detail}</span>
                </div>
              </div>
              {index < flowSteps.length - 1 ? (
                <ChevronRight aria-hidden="true" className="console-flow-arrow" size={16} />
              ) : null}
            </li>
          );
        })}
      </ol>

      {/* Role-Adaptive Interactive Action List (Apple Grouped Card) */}
      <div className="console-welcome-group">
        {actionCards.map((card, index) => {
          const isDeviceCard = card.kind === "device_inline";
          const showInlineCommand =
            isDeviceCard && !card.done && (!card.optional || expandOptionalDevice);

          return (
            <article
              className="console-welcome-card"
              data-done={card.done ? "true" : "false"}
              key={card.id}
            >
              <div className="console-welcome-card-head">
                <div className="console-welcome-card-title-row">
                  <span className="console-step-indicator" data-done={card.done ? "true" : "false"}>
                    {card.done ? <Check size={14} /> : index + 1}
                  </span>
                  <div className="console-welcome-card-text">
                    <div className="console-welcome-title-line">
                      <h2>{card.title}</h2>
                      {card.badgeText ? (
                        <ConsoleBadge
                          tone={card.done ? "success" : card.optional ? "neutral" : "accent"}
                        >
                          {card.badgeText}
                        </ConsoleBadge>
                      ) : null}
                    </div>
                    <p>{card.description}</p>
                  </div>
                </div>

                {card.kind === "link" && card.href ? (
                  <ConsoleButton
                    onClick={() => enterWorkspace(card.href)}
                    size="sm"
                    variant={card.done ? "ghost" : card.optional ? "secondary" : "primary"}
                  >
                    {card.actionLabel ?? "立即前往"}
                    <ArrowRight size={14} />
                  </ConsoleButton>
                ) : card.kind === "request_tenant" ? (
                  <ConsoleButton
                    onClick={() =>
                      void copyText(
                        "request-tenant",
                        `你好，请帮我开通 Roll 租户权限：${summary.user.displayName}（${summary.user.maskedIdentifier}）`,
                        "已复制申请信息，直接发给管理员即可",
                      )
                    }
                    size="sm"
                    variant="secondary"
                  >
                    {copiedKey === "request-tenant" ? <Check size={14} /> : <Copy size={14} />}
                    {copiedKey === "request-tenant" ? "已复制" : "复制申请信息"}
                  </ConsoleButton>
                ) : isDeviceCard && card.done ? (
                  <ConsoleButton
                    onClick={() => enterWorkspace("/console/devices")}
                    size="sm"
                    variant="ghost"
                  >
                    管理我的设备
                    <ArrowRight size={14} />
                  </ConsoleButton>
                ) : isDeviceCard && card.optional ? (
                  <ConsoleButton
                    onClick={() => setExpandOptionalDevice((open) => !open)}
                    size="sm"
                    variant="ghost"
                  >
                    {expandOptionalDevice ? <ChevronDown size={14} /> : <Terminal size={14} />}
                    {expandOptionalDevice ? "收起命令" : "展开连接命令"}
                  </ConsoleButton>
                ) : null}
              </div>

              {showInlineCommand ? (
                <div className="console-welcome-inline-body">
                  <div className="console-copy-box">
                    <div className="console-copy-box-head">
                      <span>在终端执行（自动打开浏览器授权并绑定当前目录）</span>
                      <ConsoleButton
                        onClick={() =>
                          void copyText("welcome-enroll", CLI_ENROLL_COMMAND, "已复制终端绑定命令")
                        }
                        size="sm"
                        variant="primary"
                      >
                        {copiedKey === "welcome-enroll" ? <Check size={13} /> : <Copy size={13} />}
                        {copiedKey === "welcome-enroll" ? "已复制" : "复制命令"}
                      </ConsoleButton>
                    </div>
                    <pre className="console-copy-code">{CLI_ENROLL_COMMAND}</pre>
                  </div>

                  <div className="console-welcome-inline-footer">
                    <div className="console-row-actions">
                      <ConsoleButton
                        disabled={checking}
                        onClick={() => void checkLatestStatus()}
                        size="sm"
                        variant="secondary"
                      >
                        <RefreshCw className={checking ? "spin" : undefined} size={13} />
                        {checking ? "检测中..." : "我已执行，检测连接"}
                      </ConsoleButton>
                      <ConsoleButton
                        onClick={() => setShowInstallHint((open) => !open)}
                        size="sm"
                        variant="ghost"
                      >
                        {showInstallHint ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        还没安装 Roll CLI？
                      </ConsoleButton>
                      <ConsoleButton
                        onClick={() => enterWorkspace("/console/devices?enroll=code")}
                        size="sm"
                        variant="ghost"
                      >
                        <KeyRound size={13} />
                        改用一次性配对码
                      </ConsoleButton>
                    </div>

                    {showInstallHint ? (
                      <div className="console-copy-box" style={{ marginTop: 10 }}>
                        <div className="console-copy-box-head">
                          <span>macOS / Linux 一键安装</span>
                          <ConsoleButton
                            onClick={() =>
                              void copyText(
                                "welcome-install",
                                CLI_INSTALL_COMMAND,
                                "已复制安装命令",
                              )
                            }
                            size="sm"
                            variant="secondary"
                          >
                            {copiedKey === "welcome-install" ? (
                              <Check size={13} />
                            ) : (
                              <Copy size={13} />
                            )}
                            {copiedKey === "welcome-install" ? "已复制" : "复制安装命令"}
                          </ConsoleButton>
                        </div>
                        <pre className="console-copy-code">{CLI_INSTALL_COMMAND}</pre>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </article>
          );
        })}
      </div>

      {/* Bottom Footer Bar */}
      <footer className="console-welcome-footer">
        <div className="console-welcome-footer-note">
          {allCoreDone ? (
            <>
              <CheckCircle2 size={16} style={{ color: "var(--console-success)" }} />
              <span>核心起步项均已就绪，随时可以进入工作台开始使用。</span>
            </>
          ) : summary.role === "admin" ? (
            <>
              <Users size={15} />
              <span>
                之后可随时从左侧底部「快速上手」回到这里；首次跳过后，下次登录会直接进入工作台。
              </span>
            </>
          ) : summary.tenants.grantedCount > 0 ? (
            <>
              <ShieldCheck size={15} />
              <span>你的租户权限已自动同步，无需手工配置任何客户端令牌。</span>
            </>
          ) : (
            <>
              <Ticket size={15} />
              <span>你可以先进入工作台熟悉界面，之后随时通过左侧「快速上手」回到本页。</span>
            </>
          )}
        </div>
        <ConsoleButton onClick={() => enterWorkspace()} variant="primary">
          {allCoreDone
            ? `一切就绪，进入${summary.defaultWorkspaceLabel}`
            : `进入${summary.defaultWorkspaceLabel}`}
          <ArrowRight size={15} />
        </ConsoleButton>
      </footer>
    </section>
  );
}
