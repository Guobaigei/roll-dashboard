"use client";

import { AlertCircle, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";

import { readApiError } from "@/lib/http/read-api-error";

type FieldName = "name" | "phone" | "company";
type FieldErrors = Partial<Record<FieldName, string>>;

type SubmittedState = {
  maskedPhone: string;
  deduplicated: boolean;
};

function validateField(field: FieldName, value: string): string | undefined {
  const trimmed = value.trim();
  if (field === "name") {
    if (!trimmed) return "请填写您的姓名";
    if (trimmed.length > 60) return "姓名不能超过 60 个字符";
    return undefined;
  }
  if (field === "phone") {
    if (!trimmed) return "请填写您的手机号";
    const digits = trimmed.replace(/[\s()-]/g, "");
    const isValid = /^(\+?86)?1[3-9]\d{9}$/.test(digits) || /^\+[1-9]\d{6,14}$/.test(digits);
    if (!isValid) return "请输入有效的手机号码（例如 13800138000）";
    return undefined;
  }
  if (field === "company") {
    if (!trimmed) return "请填写公司或团队名称";
    if (trimmed.length > 120) return "公司名称不能超过 120 个字符";
    return undefined;
  }
  return undefined;
}

export function AccessRequestForm({ source }: { source: string }) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [wechatId, setWechatId] = useState("");
  const [note, setNote] = useState("");
  const [website, setWebsite] = useState("");

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);

  const nameRef = useRef<HTMLInputElement | null>(null);
  const phoneRef = useRef<HTMLInputElement | null>(null);
  const companyRef = useRef<HTMLInputElement | null>(null);

  function handleBlur(field: FieldName, value: string) {
    if (!value.trim() && !fieldErrors[field]) return;
    const error = validateField(field, value);
    setFieldErrors((current) => ({ ...current, [field]: error }));
  }

  function clearFieldError(field: FieldName, nextValue: string) {
    if (!fieldErrors[field]) return;
    const error = validateField(field, nextValue);
    if (!error) {
      setFieldErrors((current) => ({ ...current, [field]: undefined }));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const nextErrors: FieldErrors = {
      name: validateField("name", name),
      phone: validateField("phone", phone),
      company: validateField("company", company),
    };

    const firstInvalid: Array<[FieldName, HTMLInputElement | null]> = [
      ["name", nameRef.current],
      ["phone", phoneRef.current],
      ["company", companyRef.current],
    ];
    const failed = firstInvalid.find(([key]) => Boolean(nextErrors[key]));
    if (failed) {
      setFieldErrors(nextErrors);
      failed[1]?.focus();
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(true);

    try {
      const response = await fetch("/api/public/access-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          company: company.trim(),
          wechatId: wechatId.trim() || undefined,
          note: note.trim() || undefined,
          source,
          website: website || undefined,
        }),
      });

      if (!response.ok) {
        setSubmitError(await readApiError(response));
        setSubmitting(false);
        return;
      }

      const body = (await response.json()) as {
        maskedPhone?: string;
        deduplicated?: boolean;
      };
      setSubmitted({
        maskedPhone: body.maskedPhone ?? phone.trim(),
        deduplicated: Boolean(body.deduplicated),
      });
      setSubmitting(false);
    } catch {
      setSubmitError("提交失败，请检查网络连接后重试");
      setSubmitting(false);
    }
  }

  if (submitted) {
    return (
      <div aria-live="polite" className="apply-card" role="status">
        <div className="apply-success">
          <div aria-hidden="true" className="apply-success-icon">
            <CheckCircle2 size={28} />
          </div>
          <h2>{submitted.deduplicated ? "已更新您的开通申请" : "开通申请已提交"}</h2>
          <p>
            我们已收到手机号 <strong>{submitted.maskedPhone}</strong>{" "}
            的开通信息，客户顾问将尽快通过电话或微信与您联系并发送专属邀请码。
          </p>
          <ol className="apply-success-steps">
            <li>
              <span>1</span>
              <div>顾问核实您的企业信息后，将为您签发绑定该手机号的专属邀请码。</div>
            </li>
            <li>
              <span>2</span>
              <div>收到注册链接后完成账号激活，即可回到 Roll 桌面端或官网直接登录使用。</div>
            </li>
          </ol>
          <Link className="apply-secondary-link" href="/register">
            已收到邀请码？前往注册
            <ArrowRight size={15} />
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="apply-card">
      <form
        aria-busy={submitting}
        className="apply-form"
        noValidate
        onSubmit={(event) => void handleSubmit(event)}
      >
        {/* Honeypot anti-spam trap */}
        <div aria-hidden="true" className="apply-honeypot">
          <label htmlFor="apply-website">Website</label>
          <input
            autoComplete="off"
            id="apply-website"
            name="website"
            onChange={(event) => setWebsite(event.target.value)}
            tabIndex={-1}
            type="text"
            value={website}
          />
        </div>

        <div className="apply-field">
          <label className="apply-label" htmlFor="apply-name">
            <span>
              姓名
              <span aria-hidden="true" className="apply-required">
                *
              </span>
            </span>
          </label>
          <input
            aria-describedby={fieldErrors.name ? "apply-name-error" : undefined}
            aria-invalid={fieldErrors.name ? "true" : "false"}
            autoComplete="name"
            className="apply-input"
            disabled={submitting}
            enterKeyHint="next"
            id="apply-name"
            maxLength={60}
            name="name"
            onBlur={() => handleBlur("name", name)}
            onChange={(event) => {
              const next = event.target.value;
              setName(next);
              clearFieldError("name", next);
            }}
            placeholder="请输入您的姓名"
            ref={nameRef}
            required
            type="text"
            value={name}
          />
          {fieldErrors.name ? (
            <p className="apply-field-error" id="apply-name-error">
              <AlertCircle aria-hidden="true" size={14} />
              <span>{fieldErrors.name}</span>
            </p>
          ) : null}
        </div>

        <div className="apply-field">
          <label className="apply-label" htmlFor="apply-phone">
            <span>
              手机号
              <span aria-hidden="true" className="apply-required">
                *
              </span>
            </span>
            <span className="apply-optional">用于接收并绑定专属邀请码</span>
          </label>
          <input
            aria-describedby={fieldErrors.phone ? "apply-phone-error" : undefined}
            aria-invalid={fieldErrors.phone ? "true" : "false"}
            autoComplete="tel"
            className="apply-input"
            disabled={submitting}
            enterKeyHint="next"
            id="apply-phone"
            inputMode="tel"
            maxLength={24}
            name="phone"
            onBlur={() => handleBlur("phone", phone)}
            onChange={(event) => {
              const next = event.target.value;
              setPhone(next);
              clearFieldError("phone", next);
            }}
            placeholder="请输入常用手机号"
            ref={phoneRef}
            required
            type="tel"
            value={phone}
          />
          {fieldErrors.phone ? (
            <p className="apply-field-error" id="apply-phone-error">
              <AlertCircle aria-hidden="true" size={14} />
              <span>{fieldErrors.phone}</span>
            </p>
          ) : null}
        </div>

        <div className="apply-field">
          <label className="apply-label" htmlFor="apply-company">
            <span>
              公司 / 团队名称
              <span aria-hidden="true" className="apply-required">
                *
              </span>
            </span>
          </label>
          <input
            aria-describedby={fieldErrors.company ? "apply-company-error" : undefined}
            aria-invalid={fieldErrors.company ? "true" : "false"}
            autoComplete="organization"
            className="apply-input"
            disabled={submitting}
            enterKeyHint="next"
            id="apply-company"
            maxLength={120}
            name="company"
            onBlur={() => handleBlur("company", company)}
            onChange={(event) => {
              const next = event.target.value;
              setCompany(next);
              clearFieldError("company", next);
            }}
            placeholder="例如：成都某连锁餐饮 / 招聘团队"
            ref={companyRef}
            required
            type="text"
            value={company}
          />
          {fieldErrors.company ? (
            <p className="apply-field-error" id="apply-company-error">
              <AlertCircle aria-hidden="true" size={14} />
              <span>{fieldErrors.company}</span>
            </p>
          ) : null}
        </div>

        <div className="apply-field">
          <label className="apply-label" htmlFor="apply-wechat">
            <span>微信号</span>
            <span className="apply-optional">选填，便于顾问更快添加您</span>
          </label>
          <input
            autoCapitalize="none"
            autoCorrect="off"
            className="apply-input"
            disabled={submitting}
            enterKeyHint="next"
            id="apply-wechat"
            maxLength={64}
            name="wechatId"
            onChange={(event) => setWechatId(event.target.value)}
            placeholder="填写微信号（如与手机号不同）"
            spellCheck={false}
            type="text"
            value={wechatId}
          />
        </div>

        <div className="apply-field">
          <label className="apply-label" htmlFor="apply-note">
            <span>业务需求 / 备注</span>
            <span className="apply-optional">选填</span>
          </label>
          <textarea
            className="apply-textarea"
            disabled={submitting}
            id="apply-note"
            maxLength={400}
            name="note"
            onChange={(event) => setNote(event.target.value)}
            placeholder="可简单介绍您的招聘规模或希望使用的场景，方便顾问提前准备方案"
            rows={3}
            value={note}
          />
        </div>

        {submitError ? (
          <div aria-live="assertive" className="apply-submit-error" role="alert">
            <AlertCircle aria-hidden="true" size={16} />
            <span>{submitError}</span>
          </div>
        ) : null}

        <button className="apply-submit-btn" disabled={submitting} type="submit">
          {submitting ? <Loader2 className="spin" size={18} /> : null}
          {submitting ? "正在提交..." : "提交开通申请"}
          {submitting ? null : <ArrowRight size={17} />}
        </button>
      </form>
    </div>
  );
}
