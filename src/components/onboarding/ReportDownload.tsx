'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import {
  downloadOnboardingReportPdf,
  getOpenInBrowserGuideLines,
  isRestrictedInAppBrowser,
  type ReportPdfOptions,
} from '@/lib/download-report-pdf';
import {
  ReportDownloadRequestError,
  isLocalHostname,
  readReportDownloadTicketFromLocation,
  redeemReportDownloadTicket,
  stripReportDownloadTicketFromUrl,
  toReportPdfOptions,
} from '@/lib/enterprise-report-download';

type Phase = 'loading' | 'inapp' | 'ready' | 'downloading' | 'done' | 'error';

/**
 * 系统浏览器打开的报告下载页：凭一次性票据取回本人报告并在本地生成 PDF，不需要登录。
 * 在微信等内置浏览器里只展示「在浏览器打开」引导，不兑换票据（否则票据会被内置浏览器用掉）。
 */
export default function ReportDownload({ slug, apiBaseUrl }: { slug: string; apiBaseUrl: string }) {
  const [phase, setPhase] = useState<Phase>('loading');
  const [message, setMessage] = useState('');
  const optionsRef = useRef<ReportPdfOptions | null>(null);
  const startedRef = useRef(false);
  const homeHref = `/${slug}`;

  const download = useCallback(async () => {
    const options = optionsRef.current;
    if (!options) return;
    setPhase('downloading');
    setMessage('');
    try {
      await downloadOnboardingReportPdf(options);
      setPhase('done');
      setMessage(`报告已生成（共 ${options.sections.length} 个量表），请在浏览器的下载列表中查看。`);
    } catch (error) {
      setPhase('ready');
      setMessage(
        error instanceof Error && error.message ? `报告生成失败：${error.message}` : '报告生成失败，请点击下方按钮重试',
      );
    }
  }, []);

  useEffect(() => {
    // 开发模式 StrictMode 会重复执行副作用；票据只能兑换一次
    if (startedRef.current) return;
    startedRef.current = true;

    if (isRestrictedInAppBrowser()) {
      setPhase('inapp');
      return;
    }
    const { protocol, hostname, href } = window.location;
    if (protocol !== 'https:' && !isLocalHostname(hostname)) {
      window.location.replace(href.replace(/^http:/i, 'https:'));
      return;
    }
    const ticket = readReportDownloadTicketFromLocation();
    stripReportDownloadTicketFromUrl();
    if (!ticket) {
      setPhase('error');
      setMessage('下载链接无效，请回到原页面重新点击下载报告。');
      return;
    }

    (async () => {
      try {
        const payload = await redeemReportDownloadTicket(apiBaseUrl, slug, ticket);
        if (!payload.reports.length) {
          setPhase('error');
          setMessage('暂无可下载的测评结果。');
          return;
        }
        optionsRef.current = toReportPdfOptions(payload);
        setPhase('ready');
        await download();
      } catch (error) {
        setPhase('error');
        if (error instanceof ReportDownloadRequestError) setMessage(error.message);
        else if (error instanceof TypeError) setMessage('网络连接失败，请回到原页面重新点击下载报告。');
        else setMessage('下载链接已失效，请回到原页面重新点击下载报告。');
      }
    })();
  }, [apiBaseUrl, download, slug]);

  if (phase === 'inapp') {
    return (
      <div className="relative min-h-screen bg-[#0F2E5F] px-6 pb-12 pt-40 text-white">
        <svg
          aria-hidden="true"
          viewBox="0 0 160 140"
          className="absolute right-2 top-1 h-[140px] w-[160px]"
          fill="none"
        >
          <path d="M 28 128 C 52 78, 108 48, 142 18" stroke="#fff" strokeWidth="3" strokeDasharray="8 8" />
          <path d="M 128 16 L 144 16 L 140 32" stroke="#fff" strokeWidth="3" />
        </svg>
        <div className="mx-auto max-w-md text-center">
          {getOpenInBrowserGuideLines().map((line) => (
            <p key={line} className="text-lg font-semibold leading-9">
              {line}
            </p>
          ))}
          <p className="mt-6 text-sm leading-6 text-white/80">
            在系统浏览器中打开后会自动下载本人本次的测评报告，无需重新登录。链接 10 分钟内有效，仅可使用一次。
          </p>
        </div>
      </div>
    );
  }

  const busy = phase === 'loading' || phase === 'downloading';
  const canRetry = (phase === 'ready' || phase === 'done') && optionsRef.current;

  return (
    <div className="grid min-h-screen place-items-center bg-[#F3F5F8] px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-[#E6EAF0] bg-white p-8 text-center shadow-sm">
        <h1 className="text-lg font-bold text-[#0F2E5F]">下载测评报告</h1>
        <p className={`mt-3 text-sm leading-6 ${phase === 'error' ? 'text-[#C8161D]' : 'text-[#4A5A78]'}`}>
          {phase === 'loading'
            ? '正在获取报告…'
            : phase === 'downloading'
              ? '正在生成报告，请稍候…'
              : message}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {canRetry ? (
            <button
              className="rounded-lg bg-[#1E4C9A] px-4 py-2 text-sm font-medium text-white hover:bg-[#0F2E5F] disabled:opacity-60"
              disabled={busy}
              type="button"
              onClick={download}
            >
              {phase === 'done' ? '重新下载' : '下载报告'}
            </button>
          ) : null}
          <a
            className="rounded-lg border border-[#D0D6E0] bg-white px-4 py-2 text-sm font-medium text-[#0F2E5F] no-underline hover:bg-[#F7F9FC]"
            href={homeHref}
          >
            返回企业首页
          </a>
        </div>
      </div>
    </div>
  );
}
