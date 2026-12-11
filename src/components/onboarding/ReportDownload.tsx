'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/shared/data';
import {
  downloadOnboardingReportPdf,
  formatPdfReportNo,
  getOpenInBrowserGuideLines,
  isRestrictedInAppBrowser,
  type ReportPdfOptions,
} from '@/lib/download-report-pdf';
import { OpenInBrowserGuide } from '@/components/onboarding/OpenInBrowserGuide';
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
  const [reportOptions, setReportOptions] = useState<ReportPdfOptions | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideLines, setGuideLines] = useState<string[]>([]);
  const closeGuide = useCallback(() => setGuideOpen(false), []);
  const optionsRef = useRef<ReportPdfOptions | null>(null);
  const startedRef = useRef(false);
  const homeHref = `/${slug}`;
  const onboardingHref = `/${slug}/onboarding`;

  const download = useCallback(async () => {
    const options = optionsRef.current;
    if (!options) return;
    setPhase('downloading');
    setMessage('');
    try {
      await downloadOnboardingReportPdf(options);
      setPhase('done');
      setMessage(`PDF 报告已生成并触发下载（共 ${options.sections.length} 份量表），请在浏览器的下载列表中查看。`);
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
      setGuideLines(getOpenInBrowserGuideLines());
      setGuideOpen(true);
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
      setMessage('下载链接无效或已使用，请回到测评结果页重新点击「下载报告」。');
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
        const pdfOptions = toReportPdfOptions(payload);
        optionsRef.current = pdfOptions;
        setReportOptions(pdfOptions);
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
      <div className="grid min-h-screen place-items-center bg-[#F5EFE6] px-4 py-12">
        <div className="w-full max-w-md rounded-2xl border border-[#E6EAF0] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl bg-[#1E4C9A]/10 text-[#1E4C9A]">
            <Icon name="chart" size={22} />
          </div>
          <h1 className="text-lg font-bold text-[#0F2E5F]" style={{ fontFamily: '"Noto Serif SC", serif' }}>
            在系统浏览器中下载测评报告
          </h1>
          <p className="mt-3 text-sm leading-6 text-[#4A5A78]">
            当前内置浏览器限制直接保存 PDF 文件。请点击右上角 <b>···</b>，选择「在浏览器打开」，即可免登录自动下载报告。
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              className="rounded-lg bg-[#1E4C9A] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0F2E5F]"
              type="button"
              onClick={() => setGuideOpen(true)}
            >
              查看操作指引
            </button>
            <a
              className="rounded-lg border border-[#D0D6E0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F2E5F] no-underline hover:bg-[#F7F9FC]"
              href={onboardingHref}
            >
              返回测评页
            </a>
          </div>
        </div>
        <OpenInBrowserGuide open={guideOpen} lines={guideLines} onClose={closeGuide} />
      </div>
    );
  }

  const busy = phase === 'loading' || phase === 'downloading';
  const canRetry = (phase === 'ready' || phase === 'done') && Boolean(reportOptions);
  const headerBrand = [reportOptions?.companyName, reportOptions?.siteName].filter(Boolean).join(' · ');

  return (
    <div className="grid min-h-screen place-items-center bg-[#F5EFE6] px-4 py-12">
      <div className="w-full max-w-lg rounded-2xl border border-[#E6EAF0] bg-white p-8 text-center shadow-sm">
        <div
          className={`mx-auto mb-4 grid h-12 w-12 place-items-center rounded-xl ${
            phase === 'done'
              ? 'bg-[#1F9D73]/12 text-[#1F9D73]'
              : phase === 'error'
                ? 'bg-[#C8232C]/12 text-[#C8232C]'
                : 'bg-[#1E4C9A]/10 text-[#1E4C9A]'
          }`}
        >
          <Icon name={phase === 'done' ? 'check' : phase === 'error' ? 'shield' : 'chart'} size={22} />
        </div>

        {headerBrand ? <p className="text-xs font-medium text-[#6B7A90]">{headerBrand}</p> : null}
        <h1 className="mt-1 text-xl font-bold text-[#0F2E5F]" style={{ fontFamily: '"Noto Serif SC", serif' }}>
          {phase === 'done' ? '测评报告已生成' : '下载测评报告'}
        </h1>

        <p className={`mt-3 text-sm leading-6 ${phase === 'error' ? 'text-[#C8161D]' : 'text-[#4A5A78]'}`}>
          {phase === 'loading'
            ? '正在安全验证并获取本人测评报告…'
            : phase === 'downloading'
              ? '正在排版并生成高清 PDF 报告，请稍候…'
              : message}
        </p>

        {reportOptions && reportOptions.sections.length > 0 ? (
          <div className="mt-5 rounded-xl border border-[#E8ECF3] bg-[#FAFBFD] p-4 text-left">
            <div className="text-xs font-semibold text-[#6B7A90]">本次包含的测评量表（{reportOptions.sections.length}）</div>
            <ul className="mt-2.5 space-y-2">
              {reportOptions.sections.map((sec, idx) => (
                <li
                  key={`${sec.publicId || idx}-${sec.title}`}
                  className="flex items-center justify-between gap-3 text-sm text-[#0F2E5F]"
                >
                  <span className="min-w-0 truncate font-medium">
                    {idx + 1}. {sec.title}
                  </span>
                  {sec.publicId ? (
                    <span className="shrink-0 rounded bg-[#EEF2F8] px-2 py-0.5 text-xs text-[#6B7A90]">
                      编号 {formatPdfReportNo(sec.publicId)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {canRetry ? (
            <button
              className="rounded-lg bg-[#1E4C9A] px-5 py-2.5 text-sm font-medium text-white hover:bg-[#0F2E5F] disabled:opacity-60"
              disabled={busy}
              type="button"
              onClick={download}
            >
              {phase === 'done' ? '重新下载 PDF' : '下载报告 PDF'}
            </button>
          ) : null}
          <a
            className="rounded-lg border border-[#D0D6E0] bg-white px-4 py-2.5 text-sm font-medium text-[#0F2E5F] no-underline hover:bg-[#F7F9FC]"
            href={onboardingHref}
          >
            返回测评页
          </a>
          <a
            className="rounded-lg border border-[#D0D6E0] bg-white px-4 py-2.5 text-sm font-medium text-[#4A5A78] no-underline hover:bg-[#F7F9FC]"
            href={homeHref}
          >
            企业首页
          </a>
        </div>
      </div>
    </div>
  );
}
