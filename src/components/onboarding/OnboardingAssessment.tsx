// @ts-nocheck
'use client';

import React from 'react';
import { Icon } from '@/components/shared/data';
import { SiteBeian } from '@/components/shared/SiteBeian';
import { submitEnterpriseOnboardingReports } from '@/lib/enterprise-assessments';
// 访客标识按账号隔离（`onb-visitor-{slug}-a-{accountId}`），与知识库学习回传共用
import {
  attachEnterpriseHandoffToUrl,
  createEnterpriseHandoff,
  fetchEnterpriseAuthStatus,
  readEnterpriseAccountId,
  writeEnterpriseAccountId,
} from '@/lib/enterprise-auth';
import {
  EMPTY_EMPLOYEE_INFO_FORM,
  isEmployeeInfoComplete,
} from '@/lib/enterprise-employee-info';
import {
  OnboardingProgressConflictError,
  fetchEnterpriseOnboardingProgress,
  onboardingStorageKeys,
  onboardingStorageScope,
  purgeLegacySharedOnboardingKeys,
  putEnterpriseOnboardingProgress,
  putEnterpriseOnboardingProgressWithRetry,
  type OnboardingProgressSnapshot,
} from '@/lib/enterprise-onboarding-progress';
import { createVisitorKey, getEnterpriseVisitorKey } from '@/lib/enterprise-learning';
import {
  countAnsweredItems,
  firstUnansweredIndex,
  isLocalDraftNewer,
  mergeAnswersByScale,
  onboardingDraftKeys,
  readStoredJson,
  resolveSubmissionId,
  sameAnswers,
  submissionSignature,
  writeStoredJson,
} from '@/lib/onboarding-draft';
import {
  downloadOnboardingReportPdf,
  getOpenInBrowserGuideLines,
  isRestrictedInAppBrowser,
} from '@/lib/download-report-pdf';
import { createReportDownloadUrl } from '@/lib/enterprise-report-download';
import { bandForScore, buildReportVisualModel, formatVisualScore } from '@/lib/report-visual-model';
import {
  describeDynamicAnswerIssue,
  getOnboardingQuestionInputType,
  isDynamicQuestionAnswered,
  isOnboardingMultipleQuestion,
  isOnboardingQuestionRequired,
  onboardingChoiceEntries,
  onboardingFollowUpValue,
  selectedOnboardingOptionId,
  serializeDynamicQuestionAnswer,
  setOnboardingMultipleFollowUp,
  toggleOnboardingMultipleOption,
} from '@/lib/onboarding-answers';
import {
  DEMOGRAPHICS_ANSWER_KEY,
  areDemographicAnswersComplete,
  cleanDemographicAnswers,
  demographicValueIssue,
  isDemographicValueEmpty,
  readDemographicAnswers,
  sameDemographicValue,
  summarizeDemographicAnswers,
  withDemographicAnswer,
} from '@/lib/onboarding-demographics';
import type { ThemeTweaks } from '@/lib/tokens';

const PROGRESS_SYNC_DEBOUNCE_MS = 1200;
const ALLOWED_ONBOARDING_STEPS = new Set(['welcome', 'basic', 'select', 'scale', 'scaleResult']);

// 员工心理测评 · 完整流程页面
// 步骤：欢迎 → 基础信息（含知情同意）→ 量表选择 → 单量表作答 → 量表结果 → 返回继续选择

const EMPTY_BASIC_FORM = { ...EMPTY_EMPLOYEE_INFO_FORM };

function createSubmissionId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
  } catch {}
  const hex = `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}000000000000`.slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const OnboardingAssessment = ({
  tweaks,
  scales,
  companyName = '员工心理关爱平台',
  siteName = '心安 EAP',
  logoUrl = '/static/uploads/eap-default-logo.png',
  slogan = '专业测评，贴心陪伴',
  homeHref = '/',
  slug,
  accountId = null,
  apiBaseUrl = '',
  employeeInfoFields,
  customEmployeeInfoFields,
}: {
  tweaks?: ThemeTweaks;
  scales?: unknown[];
  companyName?: string;
  siteName?: string;
  logoUrl?: string;
  slogan?: string;
  homeHref?: string;
  slug?: string;
  /** 企业站点人员 Id；有值时 localStorage 按账号隔离并同步服务端进度 */
  accountId?: number | null;
  apiBaseUrl?: string;
  employeeInfoFields?: string[];
  customEmployeeInfoFields?: Array<{ id: string; label: string }>;
}) => {
  const primary = tweaks?.primary || '#1E4C9A';
  const primaryDark = tweaks?.primaryDark || '#0F2E5F';
  const accent = tweaks?.accent || '#C8161D';
  const warm = tweaks?.warm || '#F5EFE6';
  const activeScales = Array.isArray(scales) && scales.length > 0 ? scales : SCALES;

  // SSR 可能拿不到 cookie → accountId 为空；客户端再解析一次，否则跨设备进度永远不同步
  const [resolvedAccountId, setResolvedAccountId] = React.useState(accountId ?? null);
  React.useEffect(() => {
    if (!slug) return undefined;
    if (accountId) {
      writeEnterpriseAccountId(slug, accountId);
      setResolvedAccountId(accountId);
      return undefined;
    }
    const cached = readEnterpriseAccountId(slug);
    if (cached) {
      setResolvedAccountId(cached);
      return undefined;
    }
    let cancelled = false;
    fetchEnterpriseAuthStatus(apiBaseUrl, slug)
      .then((status) => {
        const id = status?.profile?.id;
        if (cancelled || !id) return;
        writeEnterpriseAccountId(slug, id);
        setResolvedAccountId(id);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [accountId, apiBaseUrl, slug]);

  const storageScope = onboardingStorageScope(slug || companyName || 'default', resolvedAccountId);
  const {
    progressKey,
    answersKey,
    basicKey,
    completedKey,
    resultsKey,
    visitorKeyStorage,
  } = onboardingStorageKeys(storageScope, slug, resolvedAccountId);
  // 本机暂存：续答位置 / 重答草稿 / 待提交编号 / 本机最后作答时间（见 lib/onboarding-draft.ts）
  const { resumeKey, savedAtKey, retakeKey, pendingKey } = onboardingDraftKeys(storageScope);
  const syncToServer = Boolean(slug && resolvedAccountId);

  // 服务端与首屏客户端统一从 welcome 开始，避免 localStorage 造成 hydration 报错
  const [step, setStep] = React.useState('welcome');
  const [activeScaleId, setActiveScaleId] = React.useState('');
  const [answersByScale, setAnswersByScale] = React.useState({});
  const [completedScaleIds, setCompletedScaleIds] = React.useState([]);
  const [resultsByScale, setResultsByScale] = React.useState({});
  const [basicForm, setBasicForm] = React.useState(EMPTY_BASIC_FORM);
  const [visitorKey, setVisitorKey] = React.useState('');
  const [progressReady, setProgressReady] = React.useState(false);
  const [submitError, setSubmitError] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [syncNotice, setSyncNotice] = React.useState('');
  // 已完成量表的重新作答：答案单独存本机，提交成功前不动原答案与原结果
  const [retakeDrafts, setRetakeDrafts] = React.useState({});
  // 当前作答页是否为重答（打开量表时确定，避免作答途中被同步状态切换）
  const [retakeScaleId, setRetakeScaleId] = React.useState('');
  // 刷新 / 重新打开后自动回到的作答位置（用于提示与定位到第一道未答题）
  const [resumeInfo, setResumeInfo] = React.useState(null);
  const [draftNotice, setDraftNotice] = React.useState('');
  const submittingRef = React.useRef(false);
  const serverUpdatedAtRef = React.useRef(null);
  const suppressServerSyncRef = React.useRef(true);
  const skipNextAutoSyncRef = React.useRef(false);
  const lastRemoteRef = React.useRef<OnboardingProgressSnapshot | null>(null);
  const remoteLoadedRef = React.useRef(false);
  const stepRef = React.useRef(step);
  stepRef.current = step;
  const basicComplete = isEmployeeInfoComplete(basicForm, employeeInfoFields);

  const activeScale = React.useMemo(
    () => activeScales.find((s) => s?.id === activeScaleId) || null,
    [activeScales, activeScaleId],
  );
  const currentResult = resultsByScale[activeScaleId] || null;
  const completedIdsForUi = React.useMemo(() => {
    const ids = new Set((completedScaleIds || []).map(String));
    Object.entries(resultsByScale || {}).forEach(([id, value]) => {
      if (value && typeof value === 'object' && (value.publicId || value.submittedAt || value.result)) {
        ids.add(String(id));
      }
    });
    return Array.from(ids);
  }, [completedScaleIds, resultsByScale]);
  const completedCount = completedIdsForUi.length;
  const retakeMode = Boolean(activeScaleId) && retakeScaleId === activeScaleId;
  /** 选择页上每张量表的暂存情况：首次作答的进度，或已完成量表的重答进度（按当前题目定义计数） */
  const draftStatusByScale = React.useMemo(() => {
    const done = new Set(completedIdsForUi.map(String));
    const status = {};
    activeScales.forEach((scale) => {
      if (!scale?.id) return;
      const id = String(scale.id);
      if (done.has(id)) {
        const draft = retakeDrafts[id];
        if (draft) status[id] = { retake: true, ...countAnsweredItems(scale, draft.answers) };
        return;
      }
      const counts = countAnsweredItems(scale, answersByScale[id]);
      if (counts.answered > 0) status[id] = { retake: false, ...counts };
    });
    return status;
  }, [activeScales, answersByScale, completedIdsForUi, retakeDrafts]);
  const inProgressScaleIds = React.useMemo(
    () => Object.keys(draftStatusByScale).filter((id) => !draftStatusByScale[id].retake),
    [draftStatusByScale],
  );
  const allDone = activeScales.length > 0 && completedCount >= activeScales.length;
  const reportScales = React.useMemo(() => {
    if (activeScale) return [activeScale];
    return activeScales;
  }, [activeScale, activeScales]);
  const reportQuestionCount = React.useMemo(
    () => reportScales.reduce((sum, scale) => sum + (Array.isArray(scale?.items) ? scale.items.length : Number(scale?.total) || 0), 0),
    [reportScales],
  );
  const resultPageIndex = React.useMemo(() => {
    const idx = activeScales.findIndex((s) => s?.id === activeScaleId);
    return idx >= 0 ? idx : 0;
  }, [activeScales, activeScaleId]);
  const resultPageTotal = activeScales.length;
  /** 提交当前量表后，是否还有未完成的量表（用于按钮文案与跳转） */
  const hasMoreScalesAfterSubmit = React.useMemo(() => {
    if (!activeScaleId || activeScales.length <= 1) return false;
    const doneAfter = new Set(completedIdsForUi);
    doneAfter.add(activeScaleId);
    return activeScales.some((s) => s?.id && !doneAfter.has(s.id));
  }, [activeScaleId, activeScales, completedIdsForUi]);
  const scaleSubmitLabel = retakeMode
    ? '提交重新作答 →'
    : (hasMoreScalesAfterSubmit ? '继续作答 →' : '提交作答结果 →');

  const normalizeRestorableStep = React.useCallback((raw) => {
    let saved = String(raw || '');
    if (saved === 'consent') saved = 'basic';
    if (saved === 'complete' || saved === 'report' || saved === 'scale' || saved === 'scaleResult') {
      saved = 'select';
    }
    if (saved && ALLOWED_ONBOARDING_STEPS.has(saved) && saved !== 'scale' && saved !== 'scaleResult') {
      return saved;
    }
    return null;
  }, []);

  /**
   * 套用云端进度快照。mode：
   * - 'restore'：首次加载（调用方已把本机与云端作答合并好），整体套用；
   * - 'conflict'：其他设备更新过（409），作答按题合并、本机新输入优先，不切走当前作答的量表；
   * - 'ack'：本机 PUT 成功的回执。请求途中用户可能又答了题、改了基本信息或换了量表，回执是发出时的
   *   旧快照，只能校准完成态 / 结果 / 版本号，不能回写作答、基本信息、步骤和当前量表，否则会“吞掉”新输入。
   * 完成态与结果只增不减（并集），避免先发后到的旧回执把刚提交的量表又标回未完成。
   */
  const applyProgressSnapshot = React.useCallback((snap: OnboardingProgressSnapshot, mode = 'restore') => {
    const answering = stepRef.current === 'scale' || stepRef.current === 'scaleResult';
    if (mode !== 'ack') {
      const basicInfo =
        snap.basicInfo && typeof snap.basicInfo === 'object'
          ? { ...EMPTY_BASIC_FORM, ...snap.basicInfo }
          : null;
      if (basicInfo) setBasicForm(basicInfo);

      let restored = normalizeRestorableStep(snap.step);
      // 基本信息已齐：不再停在 welcome/basic，直接进入量表选择
      if (
        isEmployeeInfoComplete(basicInfo || snap.basicInfo, employeeInfoFields)
        && (!restored || restored === 'welcome' || restored === 'basic')
      ) {
        restored = 'select';
      }
      if (restored && !answering) setStep(restored);
      if (snap.answersByScale && typeof snap.answersByScale === 'object') {
        if (mode === 'conflict') {
          setAnswersByScale((current) => mergeAnswersByScale(snap.answersByScale, current));
        } else {
          setAnswersByScale(snap.answersByScale);
        }
      }
      if (snap.activeScaleId && !answering) setActiveScaleId(String(snap.activeScaleId));
    }
    if (snap.resultsByScale && typeof snap.resultsByScale === 'object') {
      setResultsByScale((current) => ({ ...(current || {}), ...snap.resultsByScale }));
    }
    const reportIds = Array.isArray(snap.submittedReports)
      ? snap.submittedReports.map((item) => String(item?.assessmentId || '')).filter(Boolean)
      : [];
    const resultDoneIds = Object.entries(snap.resultsByScale || {})
      .filter(([, value]) => value && typeof value === 'object' && (value.publicId || value.submittedAt || value.completedAt))
      .map(([id]) => String(id));
    const remoteDone = [
      ...(Array.isArray(snap.completedScaleIds) ? snap.completedScaleIds.map(String) : []),
      ...reportIds,
      ...resultDoneIds,
    ];
    setCompletedScaleIds((current) => Array.from(new Set([...(current || []).map(String), ...remoteDone])));
    // 版本号只前进：先发后到的旧回执不把它改回去，否则下一次保存会被误判为冲突
    const nextUpdatedAt = snap.updatedAt || null;
    if (
      nextUpdatedAt
      && (!serverUpdatedAtRef.current || Date.parse(nextUpdatedAt) >= Date.parse(serverUpdatedAtRef.current))
    ) {
      serverUpdatedAtRef.current = nextUpdatedAt;
    }
    lastRemoteRef.current = snap;
  }, [employeeInfoFields, normalizeRestorableStep]);

  const buildProgressPutBody = React.useCallback((overrides = {}) => {
    const nextCompleted = overrides.completedScaleIds || completedScaleIds;
    const nextResults = overrides.resultsByScale || resultsByScale;
    const nextAnswers = overrides.answersByScale || answersByScale;
    const nextBasic = overrides.basicInfo || basicForm;
    const nextStep = overrides.step || step;
    const persistStep = (nextStep === 'scale' || nextStep === 'scaleResult') ? 'select' : nextStep;
    const allScaleIds = activeScales.map((s) => s?.id).filter(Boolean);
    const doneSet = new Set((nextCompleted || []).map(String));
    const fullyDone = allScaleIds.length > 0 && allScaleIds.every((id) => doneSet.has(String(id)));
    return {
      step: persistStep,
      activeScaleId: overrides.activeScaleId != null ? overrides.activeScaleId : activeScaleId,
      answersByScale: nextAnswers,
      basicInfo: nextBasic,
      completedScaleIds: (nextCompleted || []).map(String),
      resultsByScale: nextResults,
      status: fullyDone ? 'completed' : (overrides.status || 'in_progress'),
      clientUpdatedAt: serverUpdatedAtRef.current,
    };
  }, [
    activeScaleId,
    activeScales,
    answersByScale,
    basicForm,
    completedScaleIds,
    resultsByScale,
    step,
  ]);

  const mergeWithRemote = React.useCallback((body) => {
    const remote = lastRemoteRef.current;
    if (!remote) return body;
    const remoteAnswers = remote.answersByScale && typeof remote.answersByScale === 'object' ? remote.answersByScale : {};
    const localAnswers = body.answersByScale && typeof body.answersByScale === 'object' ? body.answersByScale : {};
    const answersByScale = { ...remoteAnswers };
    Object.entries(localAnswers).forEach(([scaleId, answers]) => {
      if (!answers || typeof answers !== 'object' || !Object.keys(answers).length) return;
      answersByScale[scaleId] = { ...(answersByScale[scaleId] || {}), ...answers };
    });
    const remoteBasic = remote.basicInfo && typeof remote.basicInfo === 'object' ? remote.basicInfo : {};
    const localBasic = body.basicInfo && typeof body.basicInfo === 'object' ? body.basicInfo : {};
    const basicInfo = { ...remoteBasic };
    Object.entries(localBasic).forEach(([key, value]) => {
      if (value != null && String(value).trim() !== '') basicInfo[key] = value;
    });
    const completedScaleIds = Array.from(new Set([
      ...(Array.isArray(remote.completedScaleIds) ? remote.completedScaleIds.map(String) : []),
      ...(Array.isArray(remote.submittedReports) ? remote.submittedReports.map((item) => String(item?.assessmentId || '')).filter(Boolean) : []),
      ...(body.completedScaleIds || []).map(String),
    ]));
    const remoteResults = remote.resultsByScale && typeof remote.resultsByScale === 'object' ? remote.resultsByScale : {};
    const localResults = body.resultsByScale && typeof body.resultsByScale === 'object' ? body.resultsByScale : {};
    return {
      ...body,
      answersByScale,
      basicInfo,
      completedScaleIds,
      resultsByScale: { ...remoteResults, ...localResults },
      status: body.status === 'completed' || remote.status === 'completed' ? 'completed' : body.status,
    };
  }, []);

  const flushProgressToServer = React.useCallback(async (overrides = {}, options = {}) => {
    if (!syncToServer || !slug || !remoteLoadedRef.current) return null;
    const retry = Boolean(options.retry);
    const keepalive = Boolean(options.keepalive);
    try {
      const body = mergeWithRemote(buildProgressPutBody(overrides));
      const saved = retry
        ? await putEnterpriseOnboardingProgressWithRetry(apiBaseUrl, slug, body, 3, { keepalive })
        : await putEnterpriseOnboardingProgress(apiBaseUrl, slug, body, { keepalive });
      if (saved) {
        suppressServerSyncRef.current = true;
        applyProgressSnapshot(saved, 'ack');
        queueMicrotask(() => { suppressServerSyncRef.current = false; });
      }
      return saved;
    } catch (error) {
      if (error instanceof OnboardingProgressConflictError) {
        suppressServerSyncRef.current = true;
        applyProgressSnapshot(error.progress, 'conflict');
        setSyncNotice('其他设备已更新进度，已加载最新内容');
        queueMicrotask(() => { suppressServerSyncRef.current = false; });
        return error.progress;
      }
      setSyncNotice('进度暂未同步到服务器，请保持页面打开稍候');
      return null;
    }
  }, [apiBaseUrl, applyProgressSnapshot, buildProgressPutBody, mergeWithRemote, slug, syncToServer]);
  React.useEffect(() => {
    let cancelled = false;
    // 本机暂存比云端新时，恢复后要尽快把本机作答补同步上去
    let pushLocalDraft = false;
    setProgressReady(false);
    suppressServerSyncRef.current = true;
    remoteLoadedRef.current = false;
    (async () => {
      try {
        if (resolvedAccountId && slug) {
          writeEnterpriseAccountId(slug, resolvedAccountId);
          purgeLegacySharedOnboardingKeys(slug);
        }
        let localBasic = null;
        const savedBasic = localStorage.getItem(basicKey);
        if (savedBasic) {
          const parsed = JSON.parse(savedBasic);
          if (parsed && typeof parsed === 'object') {
            localBasic = { ...EMPTY_BASIC_FORM, ...parsed };
            setBasicForm(localBasic);
          }
        }
        let restored = normalizeRestorableStep(localStorage.getItem(progressKey));
        if (
          isEmployeeInfoComplete(localBasic, employeeInfoFields)
          && (!restored || restored === 'welcome' || restored === 'basic')
        ) {
          restored = 'select';
        }
        if (restored) setStep(restored);
        let localAnswers = {};
        const savedAnswers = localStorage.getItem(answersKey);
        if (savedAnswers) {
          const parsed = JSON.parse(savedAnswers);
          if (parsed && typeof parsed === 'object') {
            localAnswers = parsed;
            setAnswersByScale(parsed);
          }
        }
        let localCompleted = [];
        const savedCompleted = localStorage.getItem(completedKey);
        if (savedCompleted) {
          const parsed = JSON.parse(savedCompleted);
          if (Array.isArray(parsed)) {
            localCompleted = parsed.map(String);
            setCompletedScaleIds(localCompleted);
          }
        }
        let localResults = {};
        const savedResults = localStorage.getItem(resultsKey);
        if (savedResults) {
          const parsed = JSON.parse(savedResults);
          if (parsed && typeof parsed === 'object') {
            localResults = parsed;
            setResultsByScale(parsed);
          }
        }
        const localRetakes = readStoredJson(retakeKey, {});
        setRetakeDrafts(localRetakes && typeof localRetakes === 'object' ? localRetakes : {});
        let remoteDone = [];
        const key = slug
          ? getEnterpriseVisitorKey(slug, resolvedAccountId)
          : (() => {
              let local = localStorage.getItem(visitorKeyStorage) || '';
              if (local.length < 8) {
                local = createVisitorKey();
                localStorage.setItem(visitorKeyStorage, local);
              }
              return local;
            })();
        if (!cancelled) setVisitorKey(key);

        if (syncToServer && slug) {
          const remote = await fetchEnterpriseOnboardingProgress(apiBaseUrl, slug);
          // 有进度行、已提交报告，或已有 basicInfo 时都应用（跨设备续答）
          const hasRemote =
            remote
            && (
              remote.exists
              || (remote.completedScaleIds || []).length > 0
              || (remote.submittedReports || []).length > 0
              || isEmployeeInfoComplete(remote.basicInfo, employeeInfoFields)
              || (remote.basicInfo && Object.values(remote.basicInfo).some((value) => String(value || '').trim()))
              || (remote.answersByScale && Object.keys(remote.answersByScale).length > 0)
            );
          if (!cancelled && remote) lastRemoteRef.current = remote;
          if (!cancelled && hasRemote) {
            // 云端快照可能比本机暂存旧（例如关页前最后几题还没来得及同步）：按本机最后作答时间
            // 与云端 updatedAt 比较，较新的一方逐题优先，两边的作答都保留，不再整体覆盖本机
            const localNewer = isLocalDraftNewer(readStoredJson(savedAtKey, null), remote.updatedAt);
            const remoteAnswers = mergeAnswersByScale(remote.answersByScale, {});
            const mergedAnswers = localNewer
              ? mergeAnswersByScale(remoteAnswers, localAnswers)
              : mergeAnswersByScale(localAnswers, remoteAnswers);
            // 基本信息同理按字段合并：云端的空字段不清掉本机已填内容，较新的一方优先
            const filled = (form) => Object.fromEntries(
              Object.entries(form && typeof form === 'object' ? form : {})
                .filter(([, value]) => value != null && String(value).trim() !== ''),
            );
            const remoteBasic = filled(remote.basicInfo);
            const mergedBasic = localNewer
              ? { ...remoteBasic, ...filled(localBasic) }
              : { ...filled(localBasic), ...remoteBasic };
            pushLocalDraft = (localNewer && !sameAnswers(mergedAnswers, remoteAnswers))
              || !sameAnswers(mergedBasic, remoteBasic);
            applyProgressSnapshot({ ...remote, answersByScale: mergedAnswers, basicInfo: mergedBasic }, 'restore');
            setSyncNotice('已恢复云端保存的个人信息和答题进度');
            remoteDone = [
              ...(remote.completedScaleIds || []).map(String),
              ...(remote.submittedReports || []).map((item) => String(item?.assessmentId || '')).filter(Boolean),
            ];
          } else if (!cancelled && remote?.updatedAt) {
            serverUpdatedAtRef.current = remote.updatedAt;
          }
        }

        // 续答：上次关页 / 刷新时停在作答页，就直接回到那张量表并定位到第一道未答题
        if (!cancelled) {
          const resume = readStoredJson(resumeKey, null);
          const resumeScale = resume?.scaleId
            ? activeScales.find((scale) => String(scale?.id) === String(resume.scaleId))
            : null;
          const doneIds = new Set([
            ...localCompleted,
            ...remoteDone,
            ...Object.entries(localResults)
              .filter(([, value]) => value && typeof value === 'object' && (value.publicId || value.submittedAt || value.result))
              .map(([id]) => String(id)),
          ]);
          const resumeRetake = Boolean(resume?.retake);
          const resumable = resumeScale && (
            resumeRetake
              ? Boolean(localRetakes?.[resumeScale.id])
              : !doneIds.has(String(resumeScale.id))
          );
          if (resumable) {
            setActiveScaleId(resumeScale.id);
            setRetakeScaleId(resumeRetake ? resumeScale.id : '');
            setResumeInfo({ scaleId: resumeScale.id, retake: resumeRetake });
            setStep('scale');
          } else if (resume) {
            writeStoredJson(resumeKey, null);
          }
        }
    } catch {
        if (!cancelled) {
          const key = slug ? getEnterpriseVisitorKey(slug, resolvedAccountId) : createVisitorKey();
      setVisitorKey(key);
    }
      } finally {
        if (!cancelled) {
          remoteLoadedRef.current = true;
          // 刚从云端恢复后，跳过一次防抖回写，避免空本地状态冲掉云端完成态/基本信息；
          // 本机暂存比云端新时不跳过，让这部分作答尽快补同步上去
          skipNextAutoSyncRef.current = !pushLocalDraft;
          suppressServerSyncRef.current = false;
          setProgressReady(true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [
    activeScales,
    answersKey,
    apiBaseUrl,
    applyProgressSnapshot,
    basicKey,
    completedKey,
    employeeInfoFields,
    normalizeRestorableStep,
    progressKey,
    resolvedAccountId,
    resultsKey,
    resumeKey,
    retakeKey,
    savedAtKey,
    slug,
    syncToServer,
    visitorKeyStorage,
  ]);

  React.useEffect(() => {
    if (!progressReady) return;
    try {
      // 作答/结果页不持久化步骤，刷新回到量表选择更安全
      if (step === 'scale' || step === 'scaleResult') {
        localStorage.setItem(progressKey, 'select');
      } else {
        localStorage.setItem(progressKey, step);
      }
    } catch {}
  }, [progressKey, step, progressReady]);

  React.useEffect(() => {
    if (!progressReady) return;
    try { localStorage.setItem(answersKey, JSON.stringify(answersByScale)); } catch {}
  }, [answersKey, answersByScale, progressReady]);

  React.useEffect(() => {
    if (!progressReady) return;
    try { localStorage.setItem(basicKey, JSON.stringify(basicForm)); } catch {}
  }, [basicKey, basicForm, progressReady]);

  React.useEffect(() => {
    if (!progressReady) return;
    try { localStorage.setItem(completedKey, JSON.stringify(completedScaleIds)); } catch {}
  }, [completedKey, completedScaleIds, progressReady]);

  React.useEffect(() => {
    if (!progressReady) return;
    try { localStorage.setItem(resultsKey, JSON.stringify(resultsByScale)); } catch {}
  }, [resultsKey, resultsByScale, progressReady]);

  React.useEffect(() => {
    if (!progressReady) return;
    writeStoredJson(retakeKey, Object.keys(retakeDrafts || {}).length ? retakeDrafts : null);
  }, [progressReady, retakeDrafts, retakeKey]);

  // 续答位置：停在作答页时记下量表（关页 / 刷新后直接回到这里）；通过“返回”“暂存”“提交”离开作答页就清除
  React.useEffect(() => {
    if (!progressReady) return;
    if (step === 'scale' && activeScaleId) {
      writeStoredJson(resumeKey, { scaleId: activeScaleId, retake: retakeMode, savedAt: new Date().toISOString() });
    } else {
      writeStoredJson(resumeKey, null);
    }
  }, [activeScaleId, progressReady, resumeKey, retakeMode, step]);

  React.useEffect(() => {
    if (!draftNotice) return undefined;
    const timer = window.setTimeout(() => setDraftNotice(''), 6000);
    return () => window.clearTimeout(timer);
  }, [draftNotice]);

  // 登录账号：作答等变更防抖同步到服务端（跨设备续答）
  React.useEffect(() => {
    if (!progressReady || !syncToServer || suppressServerSyncRef.current) return;
    if (skipNextAutoSyncRef.current) {
      skipNextAutoSyncRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void flushProgressToServer();
    }, PROGRESS_SYNC_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [
    answersByScale,
    basicForm,
    completedScaleIds,
    flushProgressToServer,
    progressReady,
    resultsByScale,
    step,
    syncToServer,
  ]);

  // 关页 / 切到后台时立即补一次同步（之前这里多了一行 `if (!syncNotice) return`，
  // 导致只有提示条显示的那几秒才注册监听，平时关页前的最后几题不会同步）
  React.useEffect(() => {
    if (!syncToServer) return undefined;
    const flushNow = () => {
      void flushProgressToServer({}, { keepalive: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushProgressToServer, syncToServer]);

  React.useEffect(() => {
    const timer = window.setTimeout(() => setSyncNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [syncNotice]);

  React.useEffect(() => {
    try {
      const match = String(homeHref || '').match(/^\/([^/?#]+)/);
      const slugFromHome = match?.[1] || '';
      if (slugFromHome && slugFromHome !== 'onboarding') {
        sessionStorage.setItem('gxa-enterprise-slug', slugFromHome);
      }
    } catch {}
  }, [homeHref]);

  const goto = (s) => { setStep(s); window.scrollTo({ top: 0, behavior: 'smooth' }); };

  /** value 也可以是函数：按最新作答计算新值（多选题连续勾选时不会基于过期的作答） */
  const setScaleAnswer = React.useCallback((scaleId, questionKey, value) => {
    setAnswersByScale((current) => {
      const nextForScale = { ...(current[scaleId] || {}) };
      const resolved = typeof value === 'function' ? value(nextForScale[questionKey]) : value;
      if (resolved === undefined) {
        delete nextForScale[questionKey];
      } else {
        nextForScale[questionKey] = resolved;
      }
      return {
        ...current,
        [scaleId]: nextForScale,
      };
    });
    // 记录本机最后作答时间：恢复时据此判断本机暂存与云端进度谁更新
    writeStoredJson(savedAtKey, new Date().toISOString());
  }, [savedAtKey]);

  /** 用户在基本信息页的输入：同样记录本机最后修改时间，供与云端进度合并时判断谁更新 */
  const setBasicFormFromUser = React.useCallback((next) => {
    setBasicForm(next);
    writeStoredJson(savedAtKey, new Date().toISOString());
  }, [savedAtKey]);

  /** 重新作答的答案只写进本机重答草稿，原答案与原结果在提交成功前保持不变 */
  const setRetakeAnswer = React.useCallback((scaleId, questionKey, value) => {
    setRetakeDrafts((current) => {
      const now = new Date().toISOString();
      const draft = current[scaleId] || { attemptId: createSubmissionId(), answers: {}, startedAt: now, savedAt: now };
      const answers = { ...(draft.answers || {}) };
      const resolved = typeof value === 'function' ? value(answers[questionKey]) : value;
      if (resolved === undefined) {
        delete answers[questionKey];
      } else {
        answers[questionKey] = resolved;
      }
      return { ...current, [scaleId]: { ...draft, answers, savedAt: now } };
    });
  }, []);

  const openScale = React.useCallback((scaleId) => {
    const id = String(scaleId);
    // 已完成的量表 = 重新作答：空白开始，用单独的本机草稿；之前暂存过的重答则接着答
    const isRetake = completedIdsForUi.includes(id);
    if (isRetake) {
      // 题目空白开始；答题前的基本信息沿用上一次填写的，开始答题前可以修改
      const previousDemographics = readDemographicAnswers(answersByScale[id]);
      setRetakeDrafts((current) => {
        if (current[id]) return current;
        const now = new Date().toISOString();
        const answers = Object.keys(previousDemographics).length
          ? { [DEMOGRAPHICS_ANSWER_KEY]: previousDemographics }
          : {};
        return { ...current, [id]: { attemptId: createSubmissionId(), answers, startedAt: now, savedAt: now } };
      });
    }
    setRetakeScaleId(isRetake ? id : '');
    // 有暂存进度时提示并定位到第一道未答题
    setResumeInfo(draftStatusByScale[id]?.answered > 0 ? { scaleId: id, retake: isRetake } : null);
    setActiveScaleId(scaleId);
    setSubmitError('');
    goto('scale');
  }, [answersByScale, completedIdsForUi, draftStatusByScale]);

  const openScaleResult = React.useCallback((scaleId) => {
    setActiveScaleId(scaleId);
    setSubmitError('');
    goto('scaleResult');
  }, []);

  const goToResultPage = React.useCallback((direction) => {
    if (!activeScales.length) return;
    const currentIdx = activeScales.findIndex((s) => s?.id === activeScaleId);
    const base = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx = direction === 'prev' ? base - 1 : base + 1;
    if (nextIdx < 0 || nextIdx >= activeScales.length) return;
    const next = activeScales[nextIdx];
    if (!next?.id) return;
    setActiveScaleId(next.id);
    setSubmitError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeScaleId, activeScales]);

  const buildAnswersForScale = React.useCallback((scale) => {
          // 重新作答时提交重答草稿里的答案，而不是上一次的答案
          const raw = (retakeScaleId && retakeScaleId === scale.id
            ? retakeDrafts[scale.id]?.answers
            : answersByScale[scale.id]) || {};
          const answers = {};
          (scale.items || []).forEach((item, index) => {
            const questionId = item?.id || String(index);
            const value = raw[questionId] ?? raw[index];
      if (scale?.scale === 'dynamic' && item && typeof item === 'object') {
        const serialized = serializeDynamicQuestionAnswer(item, value);
        if (serialized !== undefined) {
          answers[questionId] = serialized;
        }
        return;
      }
            if (value != null && value !== '') {
              answers[questionId] = String(value);
            }
          });
    return answers;
  }, [answersByScale, retakeDrafts, retakeScaleId]);

  /** 这一轮作答填写的人口学信息（重新作答时取重答草稿里的） */
  const readScaleDemographics = React.useCallback((scale) => readDemographicAnswers(
    retakeScaleId && retakeScaleId === scale.id
      ? retakeDrafts[scale.id]?.answers
      : answersByScale[scale.id],
  ), [answersByScale, retakeDrafts, retakeScaleId]);

  /** 结束一轮重答：丢掉重答草稿与这一轮的待提交编号 */
  const clearRetakeDraft = React.useCallback((scaleId) => {
    const id = String(scaleId || '');
    if (!id) return;
    setRetakeDrafts((current) => {
      if (!current[id]) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
    const pending = { ...(readStoredJson(pendingKey, {}) || {}) };
    if (pending[id]) {
      delete pending[id];
      writeStoredJson(pendingKey, Object.keys(pending).length ? pending : null);
    }
  }, [pendingKey]);

  /** 暂存并返回量表选择：作答随点随存在本机，这里给出明确提示，并尽快同步一次云端 */
  const saveDraftAndExit = React.useCallback(() => {
    if (activeScale) {
      const answers = retakeMode
        ? retakeDrafts[activeScale.id]?.answers
        : answersByScale[activeScale.id];
      const { answered, total } = countAnsweredItems(activeScale, answers);
      if (answered > 0) {
        setDraftNotice(`已暂存「${activeScale.name}」的${retakeMode ? '重新作答' : '作答'}进度（已答 ${answered} / ${total} 题），下次打开可接着答。`);
      }
    }
    setSubmitError('');
    setResumeInfo(null);
    goto('select');
    // 重答草稿只存本机；首次作答的进度在登录账号下同步云端，换设备也能接着答
    if (syncToServer && !retakeMode) void flushProgressToServer({ step: 'select' }, { retry: true });
  }, [activeScale, answersByScale, flushProgressToServer, retakeDrafts, retakeMode, syncToServer]);

  const discardRetake = React.useCallback(() => {
    clearRetakeDraft(activeScaleId);
    setRetakeScaleId('');
    setResumeInfo(null);
    setSubmitError('');
    setDraftNotice('已放弃本次重新作答，原结果保持不变。');
    goto('select');
  }, [activeScaleId, clearRetakeDraft]);

  const markScaleCompleted = React.useCallback((scaleId, reportPayload) => {
    setCompletedScaleIds((prev) => (prev.includes(scaleId) ? prev : [...prev, scaleId]));
    if (reportPayload) {
      setResultsByScale((prev) => ({ ...prev, [scaleId]: reportPayload }));
    }
  }, []);

  /** 当前量表提交成功后：还有未完成则进入下一张，全部完成才进结果页 */
  const advanceAfterScaleSubmit = React.useCallback((scaleId) => {
    // 与选择页一致：结果里已有报告的量表也算完成，避免把已完成的量表当成“下一张”
    const doneAfter = new Set(completedIdsForUi.map(String));
    doneAfter.add(String(scaleId));
    const currentIdx = activeScales.findIndex((s) => s?.id === scaleId);
    let next = null;
    for (let i = currentIdx + 1; i < activeScales.length; i += 1) {
      if (activeScales[i]?.id && !doneAfter.has(activeScales[i].id)) {
        next = activeScales[i];
        break;
      }
    }
    if (!next) {
      for (let i = 0; i < currentIdx; i += 1) {
        if (activeScales[i]?.id && !doneAfter.has(activeScales[i].id)) {
          next = activeScales[i];
          break;
        }
      }
    }
    setRetakeScaleId('');
    if (next?.id) {
      setActiveScaleId(next.id);
      setSubmitError('');
      setResumeInfo(draftStatusByScale[String(next.id)]?.answered > 0 ? { scaleId: next.id, retake: false } : null);
      goto('scale');
      return;
    }
    setResumeInfo(null);
    setActiveScaleId(scaleId);
    goto('scaleResult');
  }, [activeScales, completedIdsForUi, draftStatusByScale]);

  const handleSingleScaleSubmit = React.useCallback(async () => {
    if (!activeScale?.id || submittingRef.current) return;
    const scale = activeScale;
    const isRetake = retakeScaleId === scale.id;
    const answers = buildAnswersForScale(scale);
    if (scale.scale === 'dynamic') {
      const missingRequired = (scale.items || []).find((item, index) => {
        if (!item || !isOnboardingQuestionRequired(item)) return false;
        const questionId = item.id || String(index);
        return answers[questionId] === undefined;
      });
      if (missingRequired) {
        setSubmitError(`请先完成题目：${missingRequired.text || missingRequired.id}`);
        return;
      }
    } else if (Object.keys(answers).length === 0) {
      setSubmitError('请先完成量表作答');
      return;
    }
    // 有人口学题的量表：基本信息随答卷提交，后端据此选用对应的计分方案
    const demographicQuestions = Array.isArray(scale.demographics) ? scale.demographics : [];
    const rawDemographics = demographicQuestions.length ? readScaleDemographics(scale) : {};
    if (demographicQuestions.length && !areDemographicAnswersComplete(demographicQuestions, rawDemographics)) {
      setSubmitError('请先填写完整答题前的基本信息');
      return;
    }
    const demographicAnswers = cleanDemographicAnswers(demographicQuestions, rawDemographics);

    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError('');

    try {
      // apiBaseUrl 允许为空（同源 /api + Next rewrite）；仅缺 slug 或非动态量表时走演示
      if (!slug || scale.scale !== 'dynamic') {
        const mock = {
            assessmentId: scale.id,
          assessmentTitle: scale.name,
          assessmentSubtitle: scale.subtitle,
          resultSummary: '演示环境：未连接企业测评接口，以下为示意结果。',
          result: {
            type: 'sum',
            totalScore: 72,
            level: '一般偏好',
            summary: '这是本地演示结果，不代表真实计分。连接企业 API 后将展示正式报告。',
          },
        };
        setSubmitError('');
        markScaleCompleted(scale.id, mock);
        if (isRetake) clearRetakeDraft(scale.id);
        const nextCompleted = completedScaleIds.includes(scale.id)
          ? completedScaleIds
          : [...completedScaleIds, scale.id];
        const nextResults = { ...resultsByScale, [scale.id]: mock };
        void flushProgressToServer({
          step: 'select',
          completedScaleIds: nextCompleted,
          resultsByScale: nextResults,
        });
        advanceAfterScaleSubmit(scale.id);
        return;
      }

      // 提交编号：同一轮作答、同一份答案重试时沿用上次的编号，后端按编号去重；
      // 避免“服务器其实已保存、前端却超时报错”后再点提交，多出一份报告
      const pendingMap = readStoredJson(pendingKey, {}) || {};
      // 改了基本信息也算换了一份答卷（没有人口学题的量表签名与原来一致）
      const signedPayload = demographicQuestions.length ? { answers, demographicAnswers } : answers;
      const pending = resolveSubmissionId(
        pendingMap[scale.id],
        submissionSignature(signedPayload, isRetake ? retakeDrafts[scale.id]?.attemptId : null),
        createSubmissionId,
      );
      writeStoredJson(pendingKey, { ...pendingMap, [scale.id]: pending });

      const response = await submitEnterpriseOnboardingReports(apiBaseUrl, slug, {
        visitorKey: visitorKey || createVisitorKey(),
        employeeInfo: basicForm,
        reports: [{
          clientSubmissionId: pending.id,
          assessmentId: scale.id,
          assessmentVersion: Number(scale.version) > 0 ? Number(scale.version) : 1,
          answers,
          ...(demographicQuestions.length ? { demographicAnswers } : {}),
        }],
      });
      const latestPending = { ...(readStoredJson(pendingKey, {}) || {}) };
      delete latestPending[scale.id];
      writeStoredJson(pendingKey, Object.keys(latestPending).length ? latestPending : null);
      if (isRetake) {
        clearRetakeDraft(scale.id);
        // 下次重新作答时沿用这次提交的基本信息
        if (demographicQuestions.length) setScaleAnswer(scale.id, DEMOGRAPHICS_ANSWER_KEY, demographicAnswers);
      }
      const saved = Array.isArray(response?.reports) ? response.reports[0] : null;
      const submittedAt = new Date().toISOString();
      const reportPayload = {
        assessmentId: scale.id,
        publicId: saved?.publicId,
        assessmentTitle: saved?.assessmentTitle || scale.name,
        assessmentSubtitle: saved?.assessmentSubtitle || scale.subtitle,
        scoringType: saved?.scoringType,
        resultSummary: saved?.resultSummary || '',
        result: saved?.result || null,
        // 按人口学计分方案计分时，结果页用这套方案的区间、维度画图
        ...(saved?.reportStructure ? { reportStructure: saved.reportStructure } : {}),
        submittedAt,
        completedAt: submittedAt,
      };
      setSubmitError('');
      markScaleCompleted(scale.id, reportPayload);
      const nextCompleted = completedScaleIds.includes(scale.id)
        ? completedScaleIds
        : [...completedScaleIds, scale.id];
      const nextResults = { ...resultsByScale, [scale.id]: reportPayload };
      // 正式结果已落库：重试写回进度（含 publicId），以服务端校准结果为准
      const synced = await flushProgressToServer({
        step: 'select',
        completedScaleIds: nextCompleted,
        resultsByScale: nextResults,
      }, { retry: true, applyRemote: true });
      if (!synced) {
        setSyncNotice('答卷已提交，进度同步稍后重试');
      }
      advanceAfterScaleSubmit(scale.id);
    } catch (error) {
      const message = error instanceof Error ? error.message : '提交失败，请稍后重试';
      setSubmitError(message);
      // 提交失败不标记完成、不跳转，便于修正后重试
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [
    activeScale,
    advanceAfterScaleSubmit,
    apiBaseUrl,
    basicForm,
    buildAnswersForScale,
    clearRetakeDraft,
    completedScaleIds,
    flushProgressToServer,
    markScaleCompleted,
    pendingKey,
    readScaleDemographics,
    resultsByScale,
    retakeDrafts,
    retakeScaleId,
    setScaleAnswer,
    slug,
    visitorKey,
  ]);

  /** 下载完整报告：把已出结果的量表（全部完成时为全部，否则为当前这张）生成一份 PDF */
  const [downloadState, setDownloadState] = React.useState({ busy: false, message: '', error: false });
  /** 微信/钉钉等内置浏览器：全屏引导「在浏览器打开」，不替代真正下载 */
  const [openInBrowserGuideOpen, setOpenInBrowserGuideOpen] = React.useState(false);
  const openInBrowserGuideLines = React.useMemo(
    () => (openInBrowserGuideOpen ? getOpenInBrowserGuideLines() : []),
    [openInBrowserGuideOpen],
  );
  const handleDownloadReport = React.useCallback(async () => {
    if (downloadState.busy) return;
    const scalesForPdf = (allDone ? activeScales : (activeScale ? [activeScale] : []))
      .filter((scale) => {
        const report = resultsByScale[scale?.id];
        return report && typeof report === 'object' && (report.result || report.resultSummary);
      });
    // 无可下载结果：一律用底部提示，不上蒙层（含微信等内置浏览器）
    if (!scalesForPdf.length) {
      setDownloadState({ busy: false, error: true, message: '暂无可下载的测评结果。' });
      return;
    }
    if (isRestrictedInAppBrowser()) {
      setDownloadState({ busy: false, error: false, message: '' });
      // 已登录且每份结果都有报告编号：转到一次性报告下载页，系统浏览器打开后直接下载、无需登录
      const publicIds = scalesForPdf.map((scale) => resultsByScale[scale.id]?.publicId).filter(Boolean);
      if (slug && publicIds.length === scalesForPdf.length) {
        setDownloadState({ busy: true, error: false, message: '' });
        try {
          const downloadUrl = await createReportDownloadUrl(apiBaseUrl, slug, publicIds);
          setDownloadState({ busy: false, error: false, message: '' });
          window.location.assign(downloadUrl);
          return;
        } catch {
          // 签发失败（未启用人员登录、未登录等）时沿用原来的「在浏览器打开」引导
          setDownloadState({ busy: false, error: false, message: '' });
        }
      }
      // 把一次性交接票据挂进当前 URL，系统浏览器打开后可免密恢复登录态
      if (slug) {
        try {
          const handoff = await createEnterpriseHandoff(apiBaseUrl, slug);
          attachEnterpriseHandoffToUrl(handoff);
        } catch {
          // 签发失败仍展示引导层；用户可能需在系统浏览器中重新登录
        }
      }
      setOpenInBrowserGuideOpen(true);
      return;
    }
    setDownloadState({ busy: true, error: false, message: '' });
    try {
      await downloadOnboardingReportPdf({
        siteName,
        companyName,
        sections: scalesForPdf.map((scale) => {
          const report = resultsByScale[scale.id] || {};
          return {
            title: report.assessmentTitle || scale.name || '测评量表',
            subtitle: report.assessmentSubtitle || scale.subtitle || '',
            publicId: report.publicId,
            // 按人口学计分方案计分的答卷用实际使用的计分结构
            structure: report.reportStructure || scale.report || null,
            result: report.result && typeof report.result === 'object' ? report.result : null,
            resultSummary: report.resultSummary || '',
            disclaimer: scale.disclaimer || '',
          };
        }),
      });
      setDownloadState({ busy: false, error: false, message: `报告已生成（共 ${scalesForPdf.length} 个量表），请在浏览器的下载列表中查看。` });
    } catch (error) {
      setDownloadState({
        busy: false,
        error: true,
        message: error instanceof Error && error.message ? `报告生成失败：${error.message}` : '报告生成失败，请稍后重试',
      });
    }
  }, [activeScale, activeScales, allDone, apiBaseUrl, companyName, downloadState.busy, resultsByScale, siteName, slug]);

  const showStepper = step === 'basic' || step === 'select' || step === 'scale' || step === 'scaleResult';

  return (
    <div className="gxa-onb-root" style={{
      minHeight: '100vh',
      overflowX: 'hidden',
      overflowY: 'visible',
      background: `linear-gradient(180deg, ${warm} 0%, #FBF7F0 40%, #fff 100%)`,
      color: '#1A2846',
      fontFamily: '"Noto Sans SC", "PingFang SC", system-ui, sans-serif',
    }}>
      <OnbHeader primary={primary} primaryDark={primaryDark} step={step} companyName={companyName} siteName={siteName} logoUrl={logoUrl} homeHref={homeHref}/>

      {showStepper && <OnbStepper primary={primary} step={step}/>}

      {syncNotice ? (
        <div
          role="status"
          style={{
            maxWidth: 1120,
            margin: '12px auto 0',
            padding: '10px 16px',
            background: '#FFF8E8',
            border: '1px solid #E8D4A8',
            color: '#6B5420',
            fontSize: 13,
            borderRadius: 6,
          }}
        >
          {syncNotice}
        </div>
      ) : null}

      {draftNotice && step === 'select' ? (
        <div
          role="status"
          className="gxa-onb-notice"
          style={{
            maxWidth: 1120,
            margin: '12px auto 0',
            padding: '10px 16px',
            background: '#EEF7F2',
            border: '1px solid #BFE3D0',
            color: '#1F6B4A',
            fontSize: 13,
            lineHeight: 1.7,
            borderRadius: 6,
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
          }}
        >
          <Icon name="check" size={14} color="#1F6B4A"/>
          <span style={{ minWidth: 0 }}>{draftNotice}</span>
        </div>
      ) : null}

      <main className="gxa-onb-main" style={{ maxWidth: 1120, margin: '0 auto', padding: '40px 40px 120px' }}>
        {step === 'welcome' && (
          <StepWelcome
            assessmentCount={activeScales.length}
            primary={primary}
            primaryDark={primaryDark}
            accent={accent}
            companyName={companyName}
            slogan={slogan}
            onNext={() => goto(basicComplete ? 'select' : 'basic')}
          />
        )}
        {step === 'basic' && (
          <StepBasic
            primary={primary}
            primaryDark={primaryDark}
            visibleFields={employeeInfoFields}
            customFields={customEmployeeInfoFields}
            form={basicForm}
            setForm={setBasicFormFromUser}
            onNext={() => {
              goto('select');
              // 首次填完立刻落库，换设备可跳过基本信息
              void flushProgressToServer({ step: 'select', basicInfo: basicForm }, { retry: true });
            }}
            onBack={() => goto('welcome')}
          />
        )}
        {step === 'select' && (
          <StepScaleSelect
            scales={activeScales}
            completedScaleIds={completedIdsForUi}
            allDone={allDone}
            inProgressScaleIds={inProgressScaleIds}
            draftStatus={draftStatusByScale}
            primary={primary}
            primaryDark={primaryDark}
            homeHref={homeHref}
            onBack={() => goto(basicComplete ? 'welcome' : 'basic')}
            onStart={openScale}
            onViewResult={openScaleResult}
          />
        )}
        {step === 'scale' && activeScale && (
          <StepScale
            key={`${activeScale.id}-${retakeMode ? 'retake' : 'first'}`}
            scale={activeScale}
            primary={primary}
            primaryDark={primaryDark}
            answersByScale={retakeMode
              ? { [activeScale.id]: retakeDrafts[activeScale.id]?.answers || {} }
              : answersByScale}
            setScaleAnswer={retakeMode ? setRetakeAnswer : setScaleAnswer}
            submitting={submitting}
            submitError={submitError}
            nextLabel={scaleSubmitLabel}
            retake={retakeMode}
            resumed={Boolean(resumeInfo && resumeInfo.scaleId === activeScale.id)}
            onDiscardRetake={discardRetake}
            onSubmit={handleSingleScaleSubmit}
            onBack={saveDraftAndExit}
          />
        )}
        {step === 'scaleResult' && (
          <StepReport
            report={currentResult}
            scale={activeScale}
            scales={allDone ? activeScales : reportScales}
            assessmentCount={Math.max(allDone ? activeScales.length : reportScales.length, 1)}
            questionCount={Math.max(reportQuestionCount, 1)}
            primary={primary}
            primaryDark={primaryDark}
            accent={accent}
            warm={warm}
            companyName={companyName}
            siteName={siteName}
            homeHref={homeHref}
            submitError={submitError}
            resultPageIndex={resultPageIndex}
            resultPageTotal={allDone ? resultPageTotal : 1}
            onPrevResult={allDone && resultPageTotal > 1 ? () => goToResultPage('prev') : undefined}
            onNextResult={allDone && resultPageTotal > 1 ? () => goToResultPage('next') : undefined}
            onDownload={handleDownloadReport}
            downloadState={downloadState}
            downloadScope={allDone && resultPageTotal > 1 ? 'all' : 'single'}
            onBack={() => { setSubmitError(''); goto('select'); }}
          />
        )}
      </main>

      <OnbFooter primary={primary} accent={accent} companyName={companyName} siteName={siteName}/>

      <OpenInBrowserGuide
        open={openInBrowserGuideOpen && step === 'scaleResult'}
        lines={openInBrowserGuideLines}
        onClose={() => setOpenInBrowserGuideOpen(false)}
      />
    </div>
  );
};

/** 受限内置浏览器下载引导：半透明遮罩 + 右上虚线箭头，点遮罩关闭 */
function OpenInBrowserGuide({ open, lines, onClose }) {
  React.useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="请在系统浏览器中打开后下载"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        background: 'rgba(0, 0, 0, 0.72)',
        cursor: 'pointer',
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* 相对视口右上定位，适配全面屏 / 不同机型；箭头指向微信等原生 ··· 一带 */}
      <svg
        aria-hidden="true"
        viewBox="0 0 160 140"
        preserveAspectRatio="xMaxYMin meet"
        style={{
          position: 'absolute',
          top: 'max(4px, env(safe-area-inset-top, 0px))',
          right: 'max(6px, env(safe-area-inset-right, 0px))',
          width: 'min(42vw, 168px)',
          height: 'min(26vh, 148px)',
          pointerEvents: 'none',
          overflow: 'visible',
        }}
      >
        <path
          d="M 28 128 C 52 78, 108 48, 142 18"
          fill="none"
          stroke="#fff"
          strokeWidth="2.2"
          strokeDasharray="5 5"
          strokeLinecap="round"
        />
        <path d="M 142 18 L 128 16 L 136 30 Z" fill="#fff" />
      </svg>

      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: '40%',
          transform: 'translate(-50%, -50%)',
          width: 'min(88vw, 360px)',
          textAlign: 'center',
          color: '#fff',
          fontSize: 18,
          lineHeight: 1.85,
          fontWeight: 500,
          letterSpacing: '0.02em',
          pointerEvents: 'none',
          textShadow: '0 1px 2px rgba(0,0,0,0.35)',
          padding: '0 16px',
        }}
      >
        {(Array.isArray(lines) ? lines : []).map((line) => (
          <div key={line}>{line}</div>
        ))}
        <div style={{ marginTop: 18, fontSize: 13, fontWeight: 400, opacity: 0.75 }}>轻触屏幕关闭</div>
      </div>
    </div>
  );
}

// ==================== 顶部导航 ====================
const OnbHeader = ({ primary, primaryDark, step, companyName, siteName, logoUrl, homeHref }) => (
  <header style={{ background: '#fff', borderBottom: '1px solid #E8ECF3', position: 'sticky', top: 0, zIndex: 50 }}>
    <div className="gxa-onb-header-inner" style={{ maxWidth: 1360, margin: '0 auto', padding: '16px 40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
      <a href={homeHref} className="gxa-onb-brand-link" style={{ display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none', color: 'inherit', minWidth: 0, flex: 1 }}>
        <img src={logoUrl} alt="" className="gxa-onb-brand-logo" style={{ height: 44, width: 44, borderRadius: 6, flexShrink: 0, objectFit: 'cover' }}/>
        <div style={{ minWidth: 0 }}>
          <div className="gxa-onb-brand-title" style={{ fontSize: 18, fontWeight: 700, letterSpacing: 2, color: primary, fontFamily: '"Noto Serif SC", serif', whiteSpace: 'nowrap' }}>{siteName}</div>
          <div className="gxa-onb-brand-sub" style={{ fontSize: 11, color: '#4A5A78', letterSpacing: 1, marginTop: 2 }}>{companyName ? `${companyName} · 员工心理测评` : '员工心理测评'}</div>
        </div>
      </a>
      <div className="gxa-onb-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 24, flexShrink: 0 }}>
        <div className="gxa-onb-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#4A5A78' }}>
          <Icon name="lock" size={14} color={primary}/>
          <span>结果严格保密，不影响录用与晋升</span>
        </div>
        <a href={homeHref} className="gxa-onb-header-exit" style={{ fontSize: 13, color: '#4A5A78', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
          退出
        </a>
      </div>
    </div>
  </header>
);

// ==================== 步骤条 ====================
const STEP_ORDER = ['basic', 'select', 'scale', 'scaleResult'];
const STEP_LABELS = ['基础信息', '量表选择', '量表作答', '结果查看'];

const OnbStepper = ({ primary, step }) => {
  const currentIdx = STEP_ORDER.indexOf(step);
  return (
    <div style={{ background: '#fff', borderBottom: '1px solid #E8ECF3' }}>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '28px 40px', display: 'flex', alignItems: 'center', gap: 0 }} className="gxa-onb-stepper">
        {STEP_LABELS.map((label, i) => (
          <React.Fragment key={label}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <div style={{
                width: 30, height: 30, borderRadius: '50%',
                background: i < currentIdx ? primary : (i === currentIdx ? '#fff' : '#F0F2F6'),
                color: i < currentIdx ? '#fff' : (i === currentIdx ? primary : '#8B96A8'),
                border: i === currentIdx ? `2px solid ${primary}` : 'none',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 13, fontWeight: 600, transition: 'all .3s',
              }}>
                {i < currentIdx ? <Icon name="check" size={14}/> : i + 1}
              </div>
              <div className="gxa-onb-stepper-label" style={{ fontSize: 14, fontWeight: i === currentIdx ? 600 : 500, color: i === currentIdx ? '#0F2E5F' : (i < currentIdx ? '#4A5A78' : '#8B96A8') }}>{label}</div>
            </div>
            {i < STEP_LABELS.length - 1 && (
              <div style={{ flex: 1, height: 1, background: i < currentIdx ? primary : '#E8ECF3', margin: '0 16px', transition: 'background .3s' }}/>
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
};

// ==================== 底部 ====================
const OnbFooter = ({ primary, accent, companyName, siteName }) => (
  <footer className="gxa-onb-footer" style={{ background: '#0A1E42', color: 'rgba(255,255,255,.7)', padding: '30px 0', fontSize: 12 }}>
    <div className="gxa-onb-footer-inner" style={{ maxWidth: 1360, margin: '0 auto', padding: '0 40px' }}>
      <SiteBeian opacity={0.85} />
    </div>
  </footer>
);

// ==================== Step 1: 欢迎页 ====================
const StepWelcome = ({ assessmentCount, primary, primaryDark, accent, companyName, slogan, onNext }) => (
  <div className="gxa-onb-welcome" style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 80, alignItems: 'start', minHeight: 'auto', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
    <div className="gxa-onb-welcome-copy" style={{ minWidth: 0, maxWidth: '100%' }}>
      <div className="gxa-onb-welcome-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, background: '#fff', border: `1px solid ${primary}20`, padding: '8px 16px', borderRadius: 40, fontSize: 13, color: primary, marginBottom: 32, maxWidth: '100%', boxSizing: 'border-box', flexWrap: 'wrap' }}>
        <span style={{
          fontSize: 10, fontWeight: 700, letterSpacing: 1,
          background: accent, color: '#fff',
          padding: '2px 8px', borderRadius: 3, flexShrink: 0,
        }}>EAP</span>
        <span style={{ wordBreak: 'break-word' }}>{companyName} · 员工心理关爱</span>
      </div>

      <h1 className="gxa-onb-title" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 56, fontWeight: 700, lineHeight: 1.2, letterSpacing: 2, margin: 0, color: '#0F2E5F' }}>
        欢迎参与员工心理测评
      </h1>
      <h2 className="gxa-onb-welcome-slogan" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 30, fontWeight: 500, lineHeight: 1.4, letterSpacing: 1, margin: '20px 0 0', color: primary }}>
        {slogan}
      </h2>

      <p className="gxa-onb-welcome-desc" style={{ fontSize: 16, lineHeight: 1.95, color: '#4A5A78', marginTop: 32, maxWidth: 540 }}>
        这是一次面向员工的专业心理测评，帮助你了解当前的心理状态与支持需求。
        <br/><br/>
        这不是考核，也不是筛选 —— 而是<strong style={{ color: '#0F2E5F', fontWeight: 600 }}>为你提供心理关爱与支持</strong>的起点。
        完成后你将获得：一份可视化的心理画像、个性化的成长建议，以及可按需预约的 EAP 咨询资源。
      </p>

      {/* 四个亮点 */}
      <div className="gxa-onb-welcome-features gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 14, marginTop: 40 }}>
        {[
          { icon: 'clock', title: '仅需 30 分钟', desc: '可分次完成' },
          { icon: 'lock', title: '严格保密', desc: '不进入人事档案' },
          { icon: 'chart', title: '专业量表', desc: `${assessmentCount} 个企业授权量表` },
          { icon: 'sparkle', title: '个性化报告', desc: '含成长建议' },
        ].map(f => (
          <div key={f.title} className="gxa-onb-welcome-feature" style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div style={{ width: 40, height: 40, borderRadius: 8, background: `${primary}0C`, color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Icon name={f.icon} size={18}/>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F' }}>{f.title}</div>
              <div style={{ fontSize: 12, color: '#4A5A78', wordBreak: 'break-word' }}>{f.desc}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="gxa-onb-welcome-cta" style={{ display: 'flex', gap: 16, marginTop: 44, alignItems: 'center' }}>
        <button
          type="button"
          className="gxa-onb-welcome-start"
          onClick={onNext}
          style={{
          background: primary, color: '#fff', border: 'none',
          padding: '16px 40px', fontSize: 15, borderRadius: 4, cursor: 'pointer',
            fontWeight: 500, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 10,
          boxShadow: `0 10px 24px -10px ${primary}66`,
            whiteSpace: 'nowrap', flexShrink: 0, boxSizing: 'border-box',
          }}
        >
          开始测评 <Icon name="arrow" size={16}/>
        </button>
        <div className="gxa-onb-welcome-meta" style={{ fontSize: 13, color: '#4A5A78', lineHeight: 1.6, minWidth: 0 }}>
          <div>预计时长 30-35 分钟</div>
          <div style={{ marginTop: 2 }}>由第三方 EAP 机构 · 连心心理 提供服务</div>
        </div>
      </div>
    </div>

    {/* 右：可视化插图 —— 抽象的心理雷达图 */}
    <div className="gxa-onb-welcome-visual" style={{ position: 'relative', aspectRatio: '1/1', width: '100%', maxWidth: 480, margin: '0 auto', overflow: 'hidden' }}>
      <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: `radial-gradient(circle at 50% 45%, ${primary}20, transparent 70%)` }}/>
      <svg viewBox="-140 -140 280 280" style={{ position: 'relative', width: '100%', height: '100%', display: 'block' }}>
        {/* 装饰同心圆 */}
        {[120, 90, 60, 30].map(r => (
          <circle key={r} cx="0" cy="0" r={r} fill="none" stroke={`${primary}30`} strokeWidth="0.5" strokeDasharray="2 3"/>
        ))}
        {/* 主雷达六边形 */}
        {[100, 75, 50, 25].map(r => (
          <polygon key={r} points={`0,${-r} ${r*0.866},${-r/2} ${r*0.866},${r/2} 0,${r} ${-r*0.866},${r/2} ${-r*0.866},${-r/2}`}
            fill="none" stroke={`${primary}${r === 100 ? '80' : '30'}`} strokeWidth={r === 100 ? '1' : '0.5'}/>
        ))}
        {/* 数据 */}
        <polygon points="0,-82 68,-40 60,32 0,90 -73,-42 -68,-38"
          fill={`${primary}25`} stroke={primary} strokeWidth="1.5"/>
        {/* 数据点 */}
        {[[0,-82], [68,-40], [60,32], [0,90], [-73,-42], [-68,-38]].map((p, i) => (
          <circle key={i} cx={p[0]} cy={p[1]} r="4" fill="#fff" stroke={primary} strokeWidth="2"/>
        ))}
        {/* 标签 */}
        <text x="0" y="-115" textAnchor="middle" fontSize="11" fill="#0F2E5F" fontWeight="600">心理健康</text>
        <text x="105" y="-58" textAnchor="middle" fontSize="11" fill="#0F2E5F" fontWeight="600">性格倾向</text>
        <text x="105" y="72" textAnchor="middle" fontSize="11" fill="#0F2E5F" fontWeight="600">工作适应</text>
        <text x="0" y="120" textAnchor="middle" fontSize="11" fill="#0F2E5F" fontWeight="600">睡眠质量</text>
        <text x="-105" y="72" textAnchor="middle" fontSize="11" fill="#0F2E5F" fontWeight="600">社会支持</text>
        <text x="-105" y="-58" textAnchor="middle" fontSize="11" fill="#0F2E5F" fontWeight="600">压力承受</text>
      </svg>
    </div>
  </div>
);

// ==================== 知情同意书内容 / 弹层 ====================
const CONSENT_HIGHLIGHTS = [
            { icon: 'lock', title: '完全保密', desc: '测评结果仅您本人可见，不进入人事档案、不影响录用晋升' },
            { icon: 'shield', title: '第三方托管', desc: '数据由独立 EAP 机构（连心心理）加密存储，物理隔离于人事系统' },
            { icon: 'edit', title: '匿名 ID', desc: '数据以匿名 ID 保存，聚合分析时脱敏，管理者仅见部门级汇总' },
            { icon: 'check', title: '自愿参与', desc: '您可随时中止测评，进度自动保存；也可随时申请删除全部数据' },
];

const ConsentDocumentBody = ({ primary }) => (
  <>
    <div className="gxa-consent-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 16, marginBottom: 24 }}>
      {CONSENT_HIGHLIGHTS.map(c => (
        <div key={c.title} style={{ display: 'flex', gap: 14, padding: 16, background: '#FBFAF7', borderRadius: 6 }}>
              <div style={{ width: 40, height: 40, borderRadius: 8, background: '#fff', color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Icon name={c.icon} size={18}/>
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif' }}>{c.title}</div>
                <div style={{ fontSize: 13, color: '#4A5A78', lineHeight: 1.7, marginTop: 6 }}>{c.desc}</div>
              </div>
            </div>
          ))}
        </div>
    <div style={{ border: '1px solid #E8ECF3', borderRadius: 6, padding: '24px 28px', fontSize: 13, color: '#4A5A78', lineHeight: 1.9 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F', marginBottom: 12 }}>《心理测评知情同意书》</div>
          <p style={{ margin: '0 0 12px' }}><strong>一、测评目的</strong><br/>本次测评旨在帮助您了解自身心理健康状态，建立个人心理基线档案，并为您提供个性化的心理支持建议。</p>
          <p style={{ margin: '0 0 12px' }}><strong>二、保密条款</strong><br/>1. 您的测评结果仅您本人可见；<br/>2. 数据由第三方 EAP 机构独立存储，企业人事、行政、您的直接上级均无权访问原始数据；<br/>3. 仅在您签署额外授权后，才可向指定咨询师分享测评结果；<br/>4. 聚合数据（部门级别）会用于内部心理健康趋势分析，但已完全脱敏。</p>
          <p style={{ margin: '0 0 12px' }}><strong>三、异常情况处理</strong><br/>若测评结果显示您可能存在严重的心理困扰或自伤自杀风险，EAP 咨询师将主动通过系统内消息联系您，此过程<strong>不会通知任何管理者</strong>。</p>
          <p style={{ margin: '0 0 12px' }}><strong>四、您的权利</strong><br/>1. 随时中止测评；<br/>2. 随时申请删除您的全部数据；<br/>3. 申请导出个人测评报告；<br/>4. 对结果解读申请免费复议咨询。</p>
          <p style={{ margin: '0 0 12px' }}><strong>五、数据保存期限</strong><br/>您的原始测评数据保存 3 年，之后自动匿名化归档。</p>
      <p style={{ margin: 0 }}>如有疑问，请发送邮件至 privacy@eap-service.com。</p>
        </div>
  </>
);

const ConsentModal = ({ open, onClose, primary }) => {
  React.useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="gxa-consent-modal-title"
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 200,
        background: 'rgba(10, 30, 66, 0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16, boxSizing: 'border-box',
      }}
    >
      <div
        className="gxa-consent-modal"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: 720, maxHeight: 'min(88vh, 900px)',
          background: '#fff', borderRadius: 10, overflow: 'hidden',
          display: 'flex', flexDirection: 'column',
          boxShadow: '0 24px 60px rgba(15,46,95,.22)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '18px 22px', borderBottom: '1px solid #E8ECF3', flexShrink: 0 }}>
          <h3 id="gxa-consent-modal-title" style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif' }}>
            心理测评知情同意书
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            style={{
              background: '#FBFAF7', border: '1px solid #E8ECF3', color: '#4A5A78',
              width: 36, height: 36, borderRadius: 6, cursor: 'pointer', fontSize: 18, lineHeight: 1,
            }}
          >
            ×
          </button>
          </div>
        <div style={{ padding: '20px 22px 28px', overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}>
          <ConsentDocumentBody primary={primary}/>
      </div>
        <div style={{ padding: '14px 22px', borderTop: '1px solid #E8ECF3', flexShrink: 0, display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: primary, color: '#fff', border: 'none',
              padding: '10px 22px', borderRadius: 4, fontSize: 14, fontWeight: 500, cursor: 'pointer',
            }}
          >
            我已阅读
          </button>
        </div>
      </div>
    </div>
  );
};

// ==================== Step 2: 基础信息（含知情同意勾选） ====================
const DEFAULT_REQUIRED_FIELDS = ['empNo', 'name', 'gender', 'age', 'dept', 'post', 'category', 'workLoc'];
const DEFAULT_VISIBLE_FIELDS = [
  'empNo', 'name', 'gender', 'age', 'edu', 'joinDate',
  'dept', 'post', 'category', 'workLoc',
  'livingStatus', 'hasFamily',
];

const StepBasic = ({ primary, primaryDark, onNext, onBack, visibleFields, customFields, form, setForm }) => {
  const [consentChecked, setConsentChecked] = React.useState(false);
  const [consentOpen, setConsentOpen] = React.useState(false);
  const shown = Array.isArray(visibleFields) && visibleFields.length > 0
    ? DEFAULT_VISIBLE_FIELDS.filter((id) => visibleFields.includes(id))
    : DEFAULT_VISIBLE_FIELDS;
  const show = (id) => shown.includes(id);
  const showPersonal = ['empNo', 'name', 'gender', 'age', 'edu', 'joinDate'].some(show);
  const showJob = ['dept', 'post', 'category', 'workLoc'].some(show);
  const showLife = ['livingStatus', 'hasFamily'].some(show);
  const customList = Array.isArray(customFields) ? customFields : [];
  const shownCustom = Array.isArray(visibleFields)
    ? customList.filter((field) => field?.id && visibleFields.includes(field.id))
    : [];

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const required = DEFAULT_REQUIRED_FIELDS.filter((id) => show(id));
  const isValid = required.every(k => form[k]);
  const canProceed = isValid && consentChecked;

  return (
    <div style={{ maxWidth: 820, margin: '0 auto' }}>
      <StepIntro
        eyebrow="第 1 步 · 基础信息（约 3 分钟）"
        title="填写你的基本信息"
        desc="这些信息将用于生成更精准的适配报告 · 已脱敏加密存储"
        primary={primary}
      />

      <div className="gxa-consent-card" style={{ background: '#fff', borderRadius: 8, padding: 40, marginTop: 32, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
        {showPersonal && (
          <>
        <FormGroupTitle primary={primary} icon="edit">个人信息</FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {show('empNo') && (
                <FormField label="工号" required={required.includes('empNo')}>
            <input type="text" placeholder="例如 CSCEC-3B-20260901" value={form.empNo} onChange={e => set('empNo', e.target.value)} style={fieldStyle}/>
          </FormField>
              )}
              {show('name') && (
                <FormField label="姓名" required={required.includes('name')}>
            <input type="text" placeholder="请输入真实姓名" value={form.name} onChange={e => set('name', e.target.value)} style={fieldStyle}/>
          </FormField>
              )}
              {show('gender') && (
                <FormField label="性别" required={required.includes('gender')}>
            <SegmentedControl options={['男', '女', '不愿透露']} value={form.gender} onChange={v => set('gender', v)} primary={primary}/>
          </FormField>
              )}
              {show('age') && (
                <FormField label="年龄" required={required.includes('age')}>
            <SegmentedControl options={['≤22', '23-28', '29-35', '36-45', '46+']} value={form.age} onChange={v => set('age', v)} primary={primary}/>
          </FormField>
              )}
              {show('edu') && (
          <FormField label="学历">
            <Select value={form.edu} onChange={v => set('edu', v)} options={['大专', '本科', '硕士', '博士', '其他']}/>
          </FormField>
              )}
              {show('joinDate') && (
                <FormField label="到岗日期">
            <input type="date" value={form.joinDate} onChange={e => set('joinDate', e.target.value)} style={fieldStyle}/>
          </FormField>
              )}
        </div>
          </>
        )}

        {showJob && (
          <>
            <FormGroupTitle primary={primary} icon="building" style={{ marginTop: showPersonal ? 32 : 0 }}>岗位信息</FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {show('dept') && (
                <FormField label="所属部门" required={required.includes('dept')}>
                  <input type="text" placeholder="例如 人力资源部 / 产品研发部" value={form.dept} onChange={e => set('dept', e.target.value)} style={fieldStyle}/>
          </FormField>
              )}
              {show('post') && (
                <FormField label="岗位" required={required.includes('post')}>
                  <input type="text" placeholder="例如 产品经理 / 行政专员" value={form.post} onChange={e => set('post', e.target.value)} style={fieldStyle}/>
          </FormField>
              )}
              {show('category') && (
                <FormField label="岗位类别" required={required.includes('category')}>
                  <SegmentedControl options={['一线业务', '项目管理', '职能支持', '技术研发']} value={form.category} onChange={v => set('category', v)} primary={primary}/>
          </FormField>
              )}
              {show('workLoc') && (
                <FormField label="工作地" required={required.includes('workLoc')}>
                  <SegmentedControl options={['办公现场', '公司本部', '远程办公']} value={form.workLoc} onChange={v => set('workLoc', v)} primary={primary}/>
          </FormField>
              )}
        </div>
          </>
        )}

        {showLife && (
          <>
            <FormGroupTitle primary={primary} icon="heart" style={{ marginTop: (showPersonal || showJob) ? 32 : 0 }}>
              生活情况 <span style={{ fontSize: 11, color: '#8B96A8', fontWeight: 400, marginLeft: 8 }}>选填 · 用于识别支持系统</span>
            </FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {show('livingStatus') && (
          <FormField label="居住状况">
                  <SegmentedControl options={['与家人同住', '独居', '单位宿舍', '合租']} value={form.livingStatus} onChange={v => set('livingStatus', v)} primary={primary}/>
          </FormField>
              )}
              {show('hasFamily') && (
          <FormField label="是否与家人异地">
            <SegmentedControl options={['同城', '异地', '暂无家人']} value={form.hasFamily} onChange={v => set('hasFamily', v)} primary={primary}/>
          </FormField>
              )}
        </div>
          </>
        )}

        {shownCustom.length > 0 && (
          <>
            <FormGroupTitle primary={primary} icon="edit" style={{ marginTop: (showPersonal || showJob || showLife) ? 32 : 0 }}>
              自定义字段
            </FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {shownCustom.map((field) => (
                <FormField key={field.id} label={field.label}>
                  <input
                    type="text"
                    placeholder={`请输入${field.label}`}
                    value={form[field.id] || ''}
                    onChange={e => set(field.id, e.target.value)}
                    style={fieldStyle}
                  />
                </FormField>
              ))}
      </div>
          </>
        )}

        {/* 知情同意：链接阅读 + 勾选确认 */}
        <div style={{ marginTop: 32, paddingTop: 28, borderTop: '1px solid #E8ECF3' }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F', marginBottom: 12 }}>知情同意</div>
          <p style={{ margin: '0 0 14px', fontSize: 13, color: '#4A5A78', lineHeight: 1.7 }}>
            请先阅读
            <button
              type="button"
              onClick={() => setConsentOpen(true)}
              style={{
                background: 'none', border: 'none', padding: 0, margin: '0 2px',
                color: primary, fontWeight: 600, fontSize: 13, cursor: 'pointer',
                textDecoration: 'underline', textUnderlineOffset: 3,
              }}
            >
              《知情同意书》
            </button>
            ，了解测评目的、保密原则与您的权利后再勾选确认。
          </p>
          <label
            style={{
              display: 'flex', alignItems: 'flex-start', gap: 12, cursor: 'pointer',
              padding: 16, background: consentChecked ? `${primary}08` : '#FBFAF7',
              borderRadius: 6,
              border: consentChecked ? `1.5px solid ${primary}40` : '1.5px solid transparent',
              transition: 'all .2s',
            }}
          >
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              style={{ width: 18, height: 18, marginTop: 2, accentColor: primary, flexShrink: 0 }}
            />
            <div style={{ fontSize: 14, color: '#0F2E5F', lineHeight: 1.7 }}>
              我已仔细阅读并<strong>同意</strong>
              <button
                type="button"
                onClick={(e) => { e.preventDefault(); e.stopPropagation(); setConsentOpen(true); }}
                style={{
                  background: 'none', border: 'none', padding: 0, margin: '0 2px',
                  color: primary, fontWeight: 600, fontSize: 14, cursor: 'pointer',
                  textDecoration: 'underline', textUnderlineOffset: 3,
                }}
              >
                《知情同意书》
              </button>
              全部条款。我理解本次测评的目的、保密原则、我的权利，并自愿参与本次测评。
            </div>
          </label>
        </div>
      </div>

      <StepActions onBack={onBack} onNext={onNext} nextDisabled={!canProceed} primary={primary} nextLabel="进入量表作答 →"/>

      {!canProceed && (
        <div style={{ textAlign: 'center', marginTop: 12, fontSize: 12, color: '#8B96A8' }}>
          {!isValid && required.length > 0 ? '请完成所有带 * 的必填项' : null}
          {!isValid && required.length > 0 && !consentChecked ? '，并' : null}
          {!consentChecked ? '勾选同意《知情同意书》后继续' : null}
        </div>
      )}

      <ConsentModal open={consentOpen} onClose={() => setConsentOpen(false)} primary={primary}/>
    </div>
  );
};

// ==================== Step 4: 量表作答 ====================
const SCALES = [
  {
    id: 'scl90',
    name: 'SCL-90 症状自评（简版）',
    subtitle: '整体心理健康筛查',
    dur: '12 分钟',
    total: 45,
    demoTotal: 6, // 页面展示的题数
    scale: 'likert5',
    scaleLabels: ['从无', '轻度', '中度', '偏重', '严重'],
    question: '在最近一个月内，你有以下感受吗？',
    items: [
      '感到紧张或容易紧张',
      '感到与他人格格不入，缺少支持',
      '容易担忧一些琐碎的事',
      '感到做事困难，注意力不集中',
      '入睡困难或睡眠质量差',
      '感到疲乏无力',
    ],
  },
  {
    id: 'mbti',
    name: 'MBTI 人格倾向（30 题精简版）',
    subtitle: '性格画像与团队协作风格',
    dur: '8 分钟',
    total: 30,
    demoTotal: 4,
    scale: 'binary',
    question: '在两个选项中，选择更接近你的一项',
    items: [
      { a: '我倾向于从与人交流中获得能量', b: '我倾向于独处后感觉充电' },
      { a: '我更关注具体的事实和细节', b: '我更关注可能性与整体图景' },
      { a: '我倾向于用逻辑分析做决定', b: '我倾向于考虑对人的影响做决定' },
      { a: '我喜欢有明确的计划和结论', b: '我喜欢保持开放和灵活' },
    ],
  },
  {
    id: 'adapt',
    name: '工作适应性问卷',
    subtitle: '岗位适应度评估',
    dur: '5 分钟',
    total: 20,
    demoTotal: 5,
    scale: 'likert5',
    scaleLabels: ['完全不同意', '不太同意', '一般', '比较同意', '完全同意'],
    question: '请评估你对以下描述的认同程度',
    items: [
      '我对未来 3 个月的工作内容有比较清晰的了解',
      '我认为我目前的岗位与我的能力和兴趣相匹配',
      '我能适应当前岗位的工作节奏',
      '我与同事的沟通与协作比较顺畅',
      '我感到我可以从领导那里获得必要的指导',
    ],
  },
  {
    id: 'ssrs',
    name: '社会支持评定量表 (SSRS)',
    subtitle: '家庭 / 同事 / 组织支持系统',
    dur: '4 分钟',
    total: 10,
    demoTotal: 4,
    scale: 'likert5',
    scaleLabels: ['完全没有', '很少', '一般', '较多', '非常多'],
    question: '当你遇到困难时，能获得以下方面的支持吗？',
    items: [
      '来自家人的情感支持',
      '来自密友或同事的倾听与理解',
      '来自单位/领导的关心与照顾',
      '来自专业机构（如 EAP、心理咨询）的帮助',
    ],
  },
  {
    id: 'psqi',
    name: 'PSQI 睡眠质量指数',
    subtitle: '一线员工重点关注 · 可选',
    dur: '3 分钟',
    total: 9,
    demoTotal: 4,
    scale: 'likert4',
    scaleLabels: ['很好', '较好', '较差', '很差'],
    question: '近一个月，请评价以下方面',
    items: [
      '你对整体睡眠质量的评价',
      '入睡通常需要的时间',
      '每晚实际睡眠时长',
      '白天精神状态与工作效率',
    ],
    optional: true,
  },
];

// ==================== 量表选择 ====================
const StepScaleSelect = ({
  scales,
  completedScaleIds,
  allDone,
  inProgressScaleIds,
  draftStatus = {},
  primary,
  primaryDark,
  homeHref,
  onBack,
  onStart,
  onViewResult,
}) => {
  const doneSet = new Set(completedScaleIds || []);
  const progressSet = new Set(inProgressScaleIds || []);
  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <StepIntro
        eyebrow="第 2 步 · 量表选择"
        title="选择要完成的量表"
        desc={scales.length > 1
          ? '以下为本企业授权的测评量表。多张量表将连续作答：非最后一张点「继续作答」进入下一张，全部完成后再统一查看作答结果。'
          : '以下为本企业授权的测评量表。完成作答并提交后即可查看结果。'}
        meta={[`共 ${scales.length} 个量表`, `已完成 ${doneSet.size} 个`]}
        primary={primary}
      />

      {allDone ? (
        <div style={{
          marginTop: 24, padding: '16px 18px', borderRadius: 8,
          background: `${primary}0C`, border: `1px solid ${primary}30`,
          color: '#0F2E5F', fontSize: 14, lineHeight: 1.7,
        }}>
          全部量表已完成。你可以翻页查看各量表结果，或
          <a href={homeHref} style={{ color: primary, marginLeft: 4, fontWeight: 600 }}>返回首页</a>。
        </div>
      ) : scales.length > 1 ? (
        <div style={{
          marginTop: 24, padding: '16px 18px', borderRadius: 8,
          background: '#FBFAF7', border: '1px solid #E8ECF3',
          color: '#4A5A78', fontSize: 14, lineHeight: 1.7,
        }}>
          作答结果将在全部 {scales.length} 张量表完成后统一展示。
        </div>
      ) : null}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 28 }}>
        {(scales || []).map((scale, index) => {
          const done = doneSet.has(scale.id);
          const inProgress = !done && progressSet.has(scale.id);
          const draft = draftStatus[scale.id] || null;
          const retaking = done && Boolean(draft?.retake);
          return (
            <div
              key={scale.id || index}
              className="gxa-scale-select-card"
              style={{
                background: '#fff',
                borderRadius: 8,
                border: `1px solid ${done ? `${primary}40` : '#E8ECF3'}`,
                padding: '22px 24px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 20,
                boxShadow: '0 2px 16px rgba(15,46,95,.04)',
                boxSizing: 'border-box',
                width: '100%',
                overflow: 'hidden',
              }}
            >
              <div className="gxa-scale-select-copy" style={{ minWidth: 0, flex: 1 }}>
                <div className="gxa-scale-select-heading" style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                  <div style={{
                    width: 28, height: 28, borderRadius: '50%',
                    background: done ? primary : `${primary}12`,
                    color: done ? '#fff' : primary,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 13, fontWeight: 700, flexShrink: 0, marginTop: 2,
                  }}>
                    {done ? <Icon name="check" size={14}/> : index + 1}
                  </div>
                  <h3
                    className="gxa-scale-select-name"
                    style={{
                      margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F',
                      fontFamily: '"Noto Serif SC", serif', letterSpacing: 0.5,
                      lineHeight: 1.45, flex: '1 1 160px', minWidth: 0,
                      wordBreak: 'break-word', overflowWrap: 'anywhere',
                    }}
                  >
                    {scale.name}
                  </h3>
                  {done || inProgress ? (
                    <span style={{
                      fontSize: 11, fontWeight: 600, color: primary,
                      background: `${primary}12`, padding: '3px 8px', borderRadius: 999,
                      flexShrink: 0,
                    }}>
                      {done ? '已完成' : '作答中'}
                    </span>
                  ) : null}
                  {retaking ? (
                    <span style={{
                      fontSize: 11, fontWeight: 600, color: '#8F6510',
                      background: '#E0A5281C', padding: '3px 8px', borderRadius: 999,
                      flexShrink: 0,
                    }}>
                      重新作答中
                    </span>
                  ) : null}
                </div>
                {scale.subtitle ? (
                  <div className="gxa-scale-select-sub" style={{ marginTop: 8, marginLeft: 38, fontSize: 13, color: '#4A5A78', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                    {scale.subtitle}
                  </div>
                ) : null}
                <div className="gxa-scale-select-meta" style={{ marginTop: 10, marginLeft: 38, display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12, color: '#8B96A8' }}>
                  <span>共 {scale.total || scale.items?.length || 0} 题</span>
                  {scale.dur ? <span>约 {scale.dur}</span> : null}
                  {scale.demographics?.length ? (
                    <span>答题前需填写 {scale.demographics.length} 项基本信息</span>
                  ) : null}
                  {draft && draft.answered > 0 ? (
                    <span style={{ color: retaking ? '#8F6510' : primary, fontWeight: 600 }}>
                      {retaking ? '重答' : ''}已暂存 {draft.answered} / {draft.total} 题
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="gxa-scale-select-actions" style={{ display: 'flex', gap: 10, flexShrink: 0 }}>
                {allDone && done ? (
                  <button
                    type="button"
                    onClick={() => onViewResult(scale.id)}
                    style={{
                      background: '#fff', color: primary, border: `1.5px solid ${primary}`,
                      padding: '11px 18px', borderRadius: 4, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                    }}
                  >
                    查看结果
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onStart(scale.id)}
                  style={{
                    background: done ? primaryDark : primary,
                    color: '#fff', border: 'none',
                    padding: '11px 18px', borderRadius: 4, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                  }}
                >
                  {retaking ? '继续重答' : done ? '重新作答' : inProgress ? '继续作答' : '开始作答'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 28 }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            background: 'transparent', color: '#4A5A78', border: '1px solid #D0D6E0',
            padding: '14px 26px', borderRadius: 4, fontSize: 14, cursor: 'pointer',
          }}
        >
          ← 返回基础信息
        </button>
      </div>
    </div>
  );
};

/** 选项追问的填写框：单选题显示在所选选项下方；多选题每个已选的带追问选项各显示一个 */
const ScaleFollowUpField = ({ followUp, optionLabel = '', value, onChange }) => {
  const validation = followUp?.validation || {};
  const inputStyle = {
    width: '100%', boxSizing: 'border-box', height: 38, padding: '0 12px',
    background: '#fff', border: '1.5px solid #E8ECF3', borderRadius: 4,
    fontSize: 13, color: '#1A2846', fontFamily: 'inherit', outline: 'none',
  };
  return (
    <div className="gxa-scale-followup" style={{ marginTop: 12, marginLeft: 38, padding: '12px 14px', background: '#fff', border: '1px dashed #D0D6E0', borderRadius: 4 }}>
      <div style={{ marginBottom: 8, fontSize: 12, color: '#4A5A78', lineHeight: 1.6, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
        {optionLabel ? (
          <span style={{ color: '#0F2E5F', fontWeight: 600 }}>「{optionLabel}」</span>
        ) : null}
        {followUp.label || '请补充填写'}
        {followUp.required ? '（必填）' : ''}
      </div>
      {followUp.inputType === 'number' ? (
        <input
          type="number"
          inputMode="decimal"
          aria-label={followUp.label || '请补充填写'}
          min={validation.min}
          max={validation.max}
          placeholder={validation.min != null && validation.max != null ? `${validation.min}–${validation.max}` : '请填写数字'}
          value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
          onChange={(event) => {
            const raw = event.target.value;
            const parsed = Number(raw);
            onChange(raw === '' || !Number.isFinite(parsed) ? undefined : parsed);
          }}
          style={{ ...inputStyle, maxWidth: 260 }}
        />
      ) : (
        <input
          type="text"
          aria-label={followUp.label || '请补充填写'}
          minLength={validation.minLength}
          maxLength={validation.maxLength}
          placeholder="请填写"
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => {
            const raw = event.target.value;
            onChange(raw === '' ? undefined : raw);
          }}
          style={inputStyle}
        />
      )}
    </div>
  );
};

/** 选项不多时按钮排开，便于手机上点选；更多选项用下拉框（与 EAP 端一致） */
const MAX_INLINE_DEMOGRAPHIC_OPTIONS = 6;

/** 量表的人口学题（单选 / 多选 / 填空 / 数字 / 日期）；已填写但不合规时给出提示 */
const ScaleDemographicField = ({ question, value, primary, onChange }) => {
  const labelId = `onb-demographic-${question.id}`;
  const issue = demographicValueIssue(question, value);
  const options = Array.isArray(question.options) ? question.options : [];
  const multiple = question.inputType === 'multiple';
  const inputStyle = {
    width: '100%', maxWidth: 360, boxSizing: 'border-box', height: 42, padding: '0 14px',
    background: '#fff', border: '1.5px solid #E8ECF3', borderRadius: 4,
    fontSize: 14, color: '#1A2846', fontFamily: 'inherit', outline: 'none',
  };

  let control;
  if (multiple || (question.inputType === 'single' && options.length <= MAX_INLINE_DEMOGRAPHIC_OPTIONS)) {
    const selectedValues = multiple && Array.isArray(value) ? value : [];
    const longest = options.reduce((max, option) => Math.max(max, String(option.text || '').length), 0);
    const columns = longest > 18 ? 1 : Math.min(options.length || 1, longest > 8 ? 2 : 3);
    control = (
      <div
        className="gxa-scale-options gxa-scale-options-list"
        role={multiple ? 'group' : 'radiogroup'}
        aria-labelledby={labelId}
        style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 8 }}
      >
        {options.map((option) => {
          const selected = multiple
            ? selectedValues.some((item) => sameDemographicValue(item, option.value))
            : sameDemographicValue(value, option.value);
          return (
            <button
              key={option.id}
              type="button"
              role={multiple ? 'checkbox' : 'radio'}
              aria-checked={selected}
              onClick={() => {
                if (!multiple) {
                  // 选填题再点一次可取消
                  onChange(selected && !question.required ? undefined : option.value);
                  return;
                }
                // 按选项原顺序保存已选项
                onChange(selected
                  ? selectedValues.filter((item) => !sameDemographicValue(item, option.value))
                  : options
                    .filter((item) => item.id === option.id
                      || selectedValues.some((current) => sameDemographicValue(current, item.value)))
                    .map((item) => item.value));
              }}
              style={{
                display: 'flex', alignItems: 'flex-start', gap: 10,
                padding: '12px 14px', textAlign: 'left',
                background: selected ? `${primary}0F` : '#fff',
                color: selected ? '#0F2E5F' : '#4A5A78',
                border: selected ? `1.5px solid ${primary}` : '1.5px solid #E8ECF3',
                borderRadius: 6, cursor: 'pointer', fontSize: 14, lineHeight: 1.55,
                fontWeight: selected ? 600 : 400,
                whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere',
                minWidth: 0, transition: 'background .2s, border-color .2s',
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  width: 18, height: 18, flexShrink: 0, marginTop: 2, boxSizing: 'border-box',
                  borderRadius: multiple ? 4 : '50%',
                  border: `2px solid ${selected ? primary : '#C9D1DD'}`,
                  background: multiple && selected ? primary : '#fff',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                {selected ? (
                  multiple
                    ? <Icon name="check" size={12} color="#fff" stroke={2.4}/>
                    : <span style={{ width: 8, height: 8, borderRadius: '50%', background: primary }}/>
                ) : null}
              </span>
              <span style={{ minWidth: 0 }}>{option.text}</span>
            </button>
          );
        })}
      </div>
    );
  } else if (question.inputType === 'single') {
    const selectedOption = options.find((option) => sameDemographicValue(value, option.value));
    control = (
      <div className="gxa-scale-input">
        <select
          aria-labelledby={labelId}
          value={selectedOption?.id ?? ''}
          onChange={(event) => {
            const option = options.find((item) => item.id === event.target.value);
            onChange(option ? option.value : undefined);
          }}
          style={{ ...inputStyle, cursor: 'pointer' }}
        >
          <option value="">请选择</option>
          {options.map((option) => (
            <option key={option.id} value={option.id}>{option.text}</option>
          ))}
        </select>
      </div>
    );
  } else {
    const isNumber = question.inputType === 'number';
    const isDate = question.inputType === 'date';
    const validation = question.validation || {};
    let placeholder;
    if (isNumber) {
      placeholder = validation.min != null && validation.max != null
        ? `请填写 ${validation.min}–${validation.max} 之间的数字`
        : '请填写数字';
    } else if (!isDate) {
      placeholder = '请填写';
    }
    control = (
      <div className="gxa-scale-input">
        <input
          type={isNumber ? 'number' : isDate ? 'date' : 'text'}
          inputMode={isNumber ? 'decimal' : undefined}
          aria-labelledby={labelId}
          placeholder={placeholder}
          min={validation.min}
          max={validation.max}
          minLength={validation.minLength}
          maxLength={validation.maxLength}
          value={value == null ? '' : String(value)}
          onChange={(event) => {
            const raw = event.target.value;
            if (raw === '') {
              onChange(undefined);
              return;
            }
            if (isNumber) {
              const parsed = Number(raw);
              onChange(Number.isFinite(parsed) ? parsed : undefined);
              return;
            }
            onChange(raw);
          }}
          style={inputStyle}
        />
      </div>
    );
  }

  return (
    <div className="gxa-scale-question" style={{ padding: '18px 16px 20px', background: '#FBFAF7', borderRadius: 6 }}>
      <div style={{ marginBottom: 12 }}>
        <div id={labelId} className="gxa-scale-question-text" style={{ fontSize: 15, color: '#0F2E5F', lineHeight: 1.7, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
          {question.text}
          {question.required ? (
            <span style={{ marginLeft: 4, color: '#C8161D' }}>*</span>
          ) : (
            <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8B96A8', whiteSpace: 'nowrap' }}>选填</span>
          )}
          {multiple ? (
            <span style={{ display: 'inline-block', marginLeft: 8, padding: '0 8px', borderRadius: 10, background: `${primary}14`, color: primary, fontSize: 12, fontWeight: 600, lineHeight: '20px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
              多选
            </span>
          ) : null}
        </div>
        {question.helpText ? (
          <div style={{ marginTop: 4, fontSize: 12, color: '#8B96A8', lineHeight: 1.6, wordBreak: 'break-word' }}>
            {question.helpText}
          </div>
        ) : null}
      </div>
      {control}
      {issue ? (
        <div className="gxa-scale-hint" role="alert" style={{ marginTop: 8, fontSize: 12, color: '#B4532A', lineHeight: 1.6 }}>
          {issue}
        </div>
      ) : null}
    </div>
  );
};

const StepScale = ({
  scale,
  primary,
  primaryDark,
  answersByScale,
  setScaleAnswer,
  submitting,
  submitError,
  nextLabel = '提交作答结果 →',
  retake = false,
  resumed = false,
  onDiscardRetake,
  onSubmit,
  onBack,
}) => {
  const scaleId = scale?.id || 'scale';
  const answers = answersByScale[scaleId] || {};
  // 量表自带人口学题时，答题前先填基本信息（没有人口学题的量表直接答题，与原来一致）
  const demographicQuestions = Array.isArray(scale?.demographics) ? scale.demographics : [];
  const hasDemographics = demographicQuestions.length > 0;
  const demographicValues = readDemographicAnswers(answers);
  const demographicsComplete = areDemographicAnswersComplete(demographicQuestions, demographicValues);
  // 基本信息没填完，或一道题都还没答时先停在基本信息；已经在答题的接着答
  const [phase, setPhase] = React.useState(() => (
    hasDemographics && (!demographicsComplete || countAnsweredItems(scale, answers).answered === 0)
      ? 'demographics'
      : 'questions'
  ));
  const [questionsVisited, setQuestionsVisited] = React.useState(() => phase === 'questions');
  const showDemographics = hasDemographics && phase === 'demographics';
  const goToPhase = (next) => {
    if (next === 'questions') setQuestionsVisited(true);
    setPhase(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const setDemographic = (questionId, value) => setScaleAnswer(
    scaleId,
    DEMOGRAPHICS_ANSWER_KEY,
    (current) => withDemographicAnswer(
      readDemographicAnswers({ [DEMOGRAPHICS_ANSWER_KEY]: current }),
      questionId,
      value,
    ),
  );
  // 打开时的续答定位：记下当时第一道未答题，滚过去并提示（只在打开时算一次）
  const [resumeTarget] = React.useState(() => (resumed ? firstUnansweredIndex(scale, answers) : -1));
  // 先补填基本信息时，进入答题后再定位；之后来回切换不再重复跳转
  const resumeJumpedRef = React.useRef(false);
  React.useEffect(() => {
    if (resumeTarget < 0 || showDemographics || resumeJumpedRef.current) return undefined;
    // 直接跳到第一道未答题；站点全局开了 `html { scroll-behavior: smooth }`，平滑滚动在页面刚就绪或
    // 后台标签页里容易被打断，这里临时关掉平滑效果再跳；若随后又被重置回顶部，再补跳一次
    const jump = () => {
      const el = document.querySelector(`[data-onb-question="${resumeTarget}"]`);
      if (!el) return;
      const root = document.documentElement;
      const previous = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      const rect = el.getBoundingClientRect();
      window.scrollTo(0, Math.max(0, window.scrollY + rect.top - Math.max(80, (window.innerHeight - rect.height) / 2)));
      root.style.scrollBehavior = previous;
    };
    const first = window.setTimeout(() => {
      // 真正跳转时才记下（开发环境 StrictMode 会先挂载再清理一次，不能提前记）
      resumeJumpedRef.current = true;
      jump();
    }, 250);
    const second = window.setTimeout(() => {
      if (window.scrollY < 40) jump();
    }, 900);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(second);
    };
  }, [resumeTarget, showDemographics]);
  const answerKey = (item, i) => (scale?.scale === 'dynamic' && item?.id != null ? item.id : i);
  const isItemAnswered = (item, i) => {
    const key = answerKey(item, i);
    const val = answers[key];
    if (scale?.scale === 'dynamic' && item && typeof item === 'object') {
      return isDynamicQuestionAnswered(item, val);
    }
    return val != null && val !== '';
  };
  const answered = (scale?.items || []).filter(isItemAnswered).length;
  const demoTotal = Math.max(Number(scale?.demoTotal) || (scale?.items || []).length || 0, 1);
  const isComplete = scale?.scale === 'dynamic'
    ? (scale?.items || []).length > 0 && (scale?.items || []).every(
      (item, i) => !isOnboardingQuestionRequired(item) || isItemAnswered(item, i),
    )
    : answered >= demoTotal;
  const setAns = (item, i, v) => setScaleAnswer(scaleId, answerKey(item, i), v);

  if (!scale) {
    return (
      <div style={{ maxWidth: 900, margin: '0 auto', padding: 40, textAlign: 'center', color: '#8B96A8' }}>
        暂无可用量表，请返回上一页或联系管理员。
      </div>
    );
  }

  const progressBar = (
    <div style={{
      height: 4, borderRadius: 2, marginBottom: 20,
      background: `linear-gradient(90deg, ${primary} ${(answered / demoTotal) * 100}%, #E8ECF3 ${(answered / demoTotal) * 100}%)`,
    }}/>
  );
  const intro = (
    <StepIntro
      eyebrow="第 3 步 · 量表作答"
      title={scale.name}
      desc={scale.subtitle}
      meta={[
        `共 ${scale.total || demoTotal} 题`,
        scale.dur ? `约 ${scale.dur}` : null,
        showDemographics ? `答题前需填写 ${demographicQuestions.length} 项基本信息` : null,
      ].filter(Boolean)}
      primary={primary}
    />
  );
  const cardStyle = { background: '#fff', borderRadius: 8, padding: 40, marginTop: 32, boxShadow: '0 2px 20px rgba(15,46,95,.04)' };
  const promptStyle = { fontSize: 15, color: '#0F2E5F', fontWeight: 600, marginBottom: 24, padding: '14px 18px', background: `${primary}08`, borderLeft: `3px solid ${primary}`, borderRadius: 4, lineHeight: 1.7, whiteSpace: 'pre-wrap' };
  const retakeBanner = retake ? (
    <div className="gxa-scale-banner" style={{ marginBottom: 16, padding: '12px 16px', background: '#FFF8E8', border: '1px solid #EBD7A6', borderRadius: 6, color: '#6B5420', fontSize: 13, lineHeight: 1.7, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
      <span style={{ minWidth: 0, flex: '1 1 260px' }}>
        你正在<strong>重新作答</strong>本量表：提交后会生成一份新的报告，原报告仍会保留；提交前原结果保持不变，重答进度会暂存在本机。
      </span>
      {typeof onDiscardRetake === 'function' ? (
        <button
          type="button"
          onClick={onDiscardRetake}
          style={{ background: 'transparent', border: '1px solid #D9C28A', color: '#6B5420', padding: '4px 12px', borderRadius: 4, fontSize: 12, cursor: 'pointer', flexShrink: 0 }}
        >
          放弃重答
        </button>
      ) : null}
    </div>
  ) : null;
  const submitErrorBox = submitError ? (
    <div style={{ marginTop: 12, padding: '12px 16px', background: '#FFF6F4', border: '1px solid #F3C6C2', borderRadius: 4, color: '#8A2F2A', fontSize: 13, lineHeight: 1.6 }}>
      {submitError}
    </div>
  ) : null;

  if (showDemographics) {
    const missingRequired = demographicQuestions.filter(
      (question) => question.required && isDemographicValueEmpty(demographicValues[question.id]),
    ).length;
    return (
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        {progressBar}
        {intro}
        <div className="gxa-scale-card" style={cardStyle}>
          {retakeBanner}
          {resumed && answered > 0 && !questionsVisited ? (
            <div role="status" className="gxa-scale-banner" style={{ marginBottom: 16, padding: '12px 16px', background: '#EEF7F2', border: '1px solid #BFE3D0', borderRadius: 6, color: '#1F6B4A', fontSize: 13, lineHeight: 1.7, display: 'flex', alignItems: 'flex-start', gap: 8 }}>
              <Icon name="check" size={14} color="#1F6B4A"/>
              <span style={{ minWidth: 0 }}>
                已恢复你暂存的作答进度（已答 {answered} / {demoTotal} 题），请先补充下方的基本信息，再接着答题。
              </span>
            </div>
          ) : null}
          <div className="gxa-scale-prompt" style={promptStyle}>
            开始答题前，请先填写以下基本信息，用于生成更准确的报告。
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {demographicQuestions.map((question) => (
              <ScaleDemographicField
                key={question.id}
                question={question}
                value={demographicValues[question.id]}
                primary={primary}
                onChange={(value) => setDemographic(question.id, value)}
              />
            ))}
          </div>
          <div style={{ marginTop: 24, padding: '12px 16px', background: `${primary}08`, borderRadius: 4, fontSize: 12, color: '#4A5A78', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Icon name="check" size={14} color={primary}/>
            填写后自动暂存在本机{missingRequired > 0 ? ` · 还有 ${missingRequired} 项必填未填写` : ''}
          </div>
          {submitErrorBox}
        </div>

        <StepActions
          onBack={onBack}
          onNext={() => goToPhase('questions')}
          nextDisabled={!demographicsComplete}
          primary={primary}
          backLabel="暂存并返回"
          nextLabel={answered > 0 ? '继续答题 →' : '开始答题 →'}
        />
      </div>
    );
  }

  const demographicSummary = hasDemographics
    ? summarizeDemographicAnswers(demographicQuestions, demographicValues)
    : '';

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      {progressBar}
      {intro}

      <div className="gxa-scale-card" style={cardStyle}>
        {retakeBanner}
        {resumeTarget >= 0 ? (
          <div role="status" className="gxa-scale-banner" style={{ marginBottom: 16, padding: '12px 16px', background: '#EEF7F2', border: '1px solid #BFE3D0', borderRadius: 6, color: '#1F6B4A', fontSize: 13, lineHeight: 1.7, display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <Icon name="check" size={14} color="#1F6B4A"/>
            <span style={{ minWidth: 0 }}>
              已恢复你暂存的作答进度（已答 {answered} / {demoTotal} 题），已为你定位到第 {resumeTarget + 1} 题，接着答就好。
            </span>
          </div>
        ) : null}
        {hasDemographics ? (
          <div className="gxa-scale-banner" style={{ marginBottom: 16, padding: '10px 16px', background: '#F6F8FB', border: '1px solid #E8ECF3', borderRadius: 6, color: '#4A5A78', fontSize: 13, lineHeight: 1.7, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <span style={{ minWidth: 0, flex: '1 1 260px', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
              <strong style={{ color: '#0F2E5F', fontWeight: 600, marginRight: 8 }}>基本信息</strong>
              {demographicSummary || '未填写'}
            </span>
            <button
              type="button"
              onClick={() => goToPhase('demographics')}
              style={{ background: 'transparent', border: `1px solid ${primary}55`, color: primary, padding: '2px 12px', borderRadius: 4, fontSize: 12, cursor: 'pointer', flexShrink: 0, lineHeight: 1.8 }}
            >
              修改
            </button>
          </div>
        ) : null}
        <div className="gxa-scale-prompt" style={promptStyle}>
          {scale.question}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {(scale.items || []).map((item, i) => {
            const qKey = answerKey(item, i);
            const selected = answers[qKey];
            const inputType = scale.scale === 'dynamic'
              ? getOnboardingQuestionInputType(item)
              : 'choice';
            const isDynamic = scale.scale === 'dynamic';
            const selectedOptionId = selectedOnboardingOptionId(selected);
            const dynamicOptions = isDynamic && inputType === 'choice' && Array.isArray(item.options)
              ? item.options
              : [];
            const multiple = isDynamic && isOnboardingMultipleQuestion(item);
            const selectedEntries = multiple ? onboardingChoiceEntries(selected) : [];
            const selectedOption = isDynamic && inputType === 'choice' && !multiple
              ? dynamicOptions.find((opt, oi) => (opt.id || oi) === selectedOptionId)
              : null;
            const followUp = selectedOption?.followUp;
            const followUpVal = onboardingFollowUpValue(selected);
            // 多选、选项较多或文字较长时用带勾选标记的列表；短选项的单选题保持一行排开
            const longestOptionLabel = dynamicOptions.reduce(
              (longest, opt) => Math.max(longest, String(opt.label || opt.text || '').length),
              0,
            );
            const listLayout = multiple || longestOptionLabel > 10 || dynamicOptions.length > 5;
            const optionColumns = listLayout
              ? (longestOptionLabel > 18 ? 1 : 2)
              : Math.min(dynamicOptions.length || 1, 5);
            const answerIssue = isDynamic ? describeDynamicAnswerIssue(item, selected) : '';
            const issueHint = answerIssue ? (
              <div className="gxa-scale-hint" role="alert" style={{ marginTop: 10, paddingLeft: 38, fontSize: 12, color: '#B4532A', lineHeight: 1.6 }}>
                {answerIssue}
              </div>
            ) : null;
            const textValue = selected && typeof selected === 'object' && typeof selected.text === 'string'
              ? selected.text
              : '';
            const numberValidation = item?.validation || {};
            return (
            <div key={item?.id || i} data-onb-question={i} className="gxa-scale-question" style={{ padding: '20px 16px 24px', background: '#FBFAF7', borderRadius: 6, scrollMarginTop: 96 }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
                <div style={{ width: 26, height: 26, borderRadius: '50%', background: primary, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, flexShrink: 0 }}>
                  {i + 1}
                </div>
                {isDynamic ? (
                  <div className="gxa-scale-question-text" style={{ flex: 1, minWidth: 0, fontSize: 15, color: '#0F2E5F', lineHeight: 1.7, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                    {item.text}
                    {multiple ? (
                      <span style={{ display: 'inline-block', marginLeft: 8, padding: '0 8px', borderRadius: 10, background: `${primary}14`, color: primary, fontSize: 12, fontWeight: 600, lineHeight: '20px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                        多选
                      </span>
                    ) : null}
                    {!isOnboardingQuestionRequired(item) ? (
                      <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8B96A8', whiteSpace: 'nowrap' }}>选填</span>
                    ) : null}
                  </div>
                ) : scale.scale === 'binary' ? (
                  <div className="gxa-scale-question-text" style={{ flex: 1, minWidth: 0, fontSize: 15, color: '#0F2E5F', lineHeight: 1.7 }}>请选择更符合你的选项</div>
                ) : (
                  <div className="gxa-scale-question-text" style={{ flex: 1, minWidth: 0, fontSize: 15, color: '#0F2E5F', lineHeight: 1.7, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{item}</div>
                )}
              </div>

              {isDynamic && inputType === 'text' ? (
                <div className="gxa-scale-input" style={{ paddingLeft: 38 }}>
                  <textarea
                    rows={3}
                    aria-label={item.text}
                    placeholder={item.helpText || '请填写'}
                    minLength={item.validation?.minLength}
                    maxLength={item.validation?.maxLength}
                    value={textValue}
                    onChange={(event) => {
                      // 清空也保留为空内容（而不是删掉作答），云端暂存里的旧内容才会被覆盖
                      setAns(item, i, { text: event.target.value });
                    }}
                    style={{
                      width: '100%', boxSizing: 'border-box', padding: '12px 14px',
                      background: '#fff', border: '1.5px solid #E8ECF3', borderRadius: 4,
                      fontSize: 14, color: '#1A2846', lineHeight: 1.6, fontFamily: 'inherit',
                      resize: 'vertical', outline: 'none', display: 'block',
                    }}
                  />
                  {item.validation?.maxLength ? (
                    <div style={{ marginTop: 4, fontSize: 12, color: '#8B96A8', textAlign: 'right' }}>
                      {textValue.length} / {item.validation.maxLength}
                    </div>
                  ) : null}
                  {issueHint}
                </div>
              ) : isDynamic && inputType === 'number' ? (
                <div className="gxa-scale-input" style={{ paddingLeft: 38 }}>
                  <input
                    type="number"
                    inputMode="decimal"
                    aria-label={item.text}
                    placeholder={
                      item.helpText
                      || (numberValidation.min != null && numberValidation.max != null
                        ? `请填写 ${numberValidation.min}–${numberValidation.max} 之间的数字`
                        : '请填写数字')
                    }
                    min={numberValidation.min}
                    max={numberValidation.max}
                    value={
                      selected && typeof selected === 'object' && 'number' in selected && Number.isFinite(selected.number)
                        ? selected.number
                        : ''
                    }
                    onChange={(event) => {
                      const raw = event.target.value;
                      const parsed = Number(raw);
                      // 清空时记为 null（而不是删掉作答），云端暂存里的旧数字才会被覆盖
                      setAns(item, i, raw === '' || !Number.isFinite(parsed) ? null : { number: parsed });
                    }}
                    style={{
                      width: '100%', maxWidth: 280, boxSizing: 'border-box', height: 42, padding: '0 14px',
                      background: '#fff', border: '1.5px solid #E8ECF3', borderRadius: 4,
                      fontSize: 14, color: '#1A2846', fontFamily: 'inherit', outline: 'none',
                    }}
                  />
                  {issueHint}
                </div>
              ) : isDynamic ? (
                <>
                  <div
                    className={listLayout ? 'gxa-scale-options gxa-scale-options-list' : 'gxa-scale-options'}
                    role={multiple ? 'group' : 'radiogroup'}
                    aria-label={item.text}
                    style={{ display: 'grid', gridTemplateColumns: `repeat(${optionColumns}, minmax(0, 1fr))`, gap: 8, paddingLeft: 38 }}
                  >
                    {dynamicOptions.map((option, oi) => {
                      const optId = option.id || oi;
                      const isOptionSelected = multiple
                        ? selectedEntries.some((entry) => entry.optionId === String(optId))
                        : selectedOptionId === optId;
                      const label = option.label || option.text;
                      return (
                        <button
                          key={optId}
                          type="button"
                          role={multiple ? 'checkbox' : 'radio'}
                          aria-checked={isOptionSelected}
                          onClick={() => {
                            if (multiple) {
                              // 按最新作答切换；全部取消时保留空数组（而不是删掉作答），云端暂存才会同步成未作答
                              setAns(item, i, (current) => toggleOnboardingMultipleOption(item, current, String(optId)));
                              return;
                            }
                            if (option.followUp) {
                              setAns(item, i, {
                                optionId: String(optId),
                                followUp: isOptionSelected ? followUpVal : undefined,
                              });
                              return;
                            }
                            setAns(item, i, optId);
                          }}
                          style={listLayout ? {
                            display: 'flex', alignItems: 'flex-start', gap: 10,
                            padding: '12px 14px', textAlign: 'left',
                            background: isOptionSelected ? `${primary}0F` : '#fff',
                            color: isOptionSelected ? '#0F2E5F' : '#4A5A78',
                            border: isOptionSelected ? `1.5px solid ${primary}` : '1.5px solid #E8ECF3',
                            borderRadius: 6, cursor: 'pointer', fontSize: 14, lineHeight: 1.55,
                            fontWeight: isOptionSelected ? 600 : 400,
                            whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere',
                            minWidth: 0, transition: 'background .2s, border-color .2s',
                          } : {
                            padding: '12px 8px', textAlign: 'center',
                            background: isOptionSelected ? primary : '#fff',
                            color: isOptionSelected ? '#fff' : '#4A5A78',
                            border: isOptionSelected ? `1.5px solid ${primary}` : '1.5px solid #E8ECF3',
                            borderRadius: 4, cursor: 'pointer', fontSize: 13,
                            whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere', lineHeight: 1.45,
                            minWidth: 0,
                          }}
                        >
                          {listLayout ? (
                            <>
                              <span
                                aria-hidden="true"
                                style={{
                                  width: 18, height: 18, flexShrink: 0, marginTop: 2, boxSizing: 'border-box',
                                  borderRadius: multiple ? 4 : '50%',
                                  border: `2px solid ${isOptionSelected ? primary : '#C9D1DD'}`,
                                  background: multiple && isOptionSelected ? primary : '#fff',
                                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                                }}
                              >
                                {isOptionSelected ? (
                                  multiple
                                    ? <Icon name="check" size={12} color="#fff" stroke={2.4}/>
                                    : <span style={{ width: 8, height: 8, borderRadius: '50%', background: primary }}/>
                                ) : null}
                              </span>
                              <span style={{ minWidth: 0 }}>{label}</span>
                            </>
                          ) : label}
                        </button>
                      );
                    })}
                  </div>
                  {multiple ? (
                    dynamicOptions.map((option) => {
                      const entry = selectedEntries.find((item2) => item2.optionId === option.id);
                      if (!entry || !option.followUp) return null;
                      return (
                        <ScaleFollowUpField
                          key={`follow-up-${option.id}`}
                          followUp={option.followUp}
                          optionLabel={option.label || option.text}
                          value={entry.followUp}
                          onChange={(value) => setAns(item, i, (current) => setOnboardingMultipleFollowUp(item, current, option.id, value))}
                        />
                      );
                    })
                  ) : followUp ? (
                    <ScaleFollowUpField
                      followUp={followUp}
                      value={followUpVal}
                      onChange={(value) => setAns(item, i, { optionId: String(selectedOptionId), followUp: value })}
                    />
                  ) : null}
                  {issueHint}
                </>
              ) : scale.scale === 'binary' ? (
                <div className="gxa-scale-options-binary" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {[item.a, item.b].map((opt, oi) => (
                    <button key={oi} type="button" onClick={() => setAns(item, i, oi)} style={{
                      padding: '18px 20px', textAlign: 'left',
                      background: selected === oi ? `${primary}12` : '#fff',
                      border: selected === oi ? `1.5px solid ${primary}` : '1.5px solid #E8ECF3',
                      color: selected === oi ? '#0F2E5F' : '#4A5A78',
                      borderRadius: 6, cursor: 'pointer',
                      fontSize: 14, lineHeight: 1.7,
                      display: 'flex', alignItems: 'flex-start', gap: 12,
                      transition: 'all .2s',
                      minWidth: 0,
                    }}>
                      <div style={{
                        width: 20, height: 20, borderRadius: '50%',
                        border: `2px solid ${selected === oi ? primary : '#D0D6E0'}`,
                        background: '#fff',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        flexShrink: 0, marginTop: 1,
                      }}>
                        {selected === oi && <div style={{ width: 10, height: 10, borderRadius: '50%', background: primary }}/>}
                      </div>
                      <span style={{ minWidth: 0, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{opt}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <div
                  className="gxa-scale-options-likert"
                  style={{ display: 'grid', gridTemplateColumns: `repeat(${scale.scaleLabels.length}, minmax(0, 1fr))`, gap: 8, paddingLeft: 38 }}
                >
                  {scale.scaleLabels.map((lbl, li) => (
                    <button key={li} type="button" onClick={() => setAns(item, i, li)} style={{
                      padding: '12px 8px', textAlign: 'center',
                      background: selected === li ? primary : '#fff',
                      color: selected === li ? '#fff' : '#4A5A78',
                      border: selected === li ? `1.5px solid ${primary}` : '1.5px solid #E8ECF3',
                      borderRadius: 4, cursor: 'pointer',
                      fontSize: 13, fontWeight: selected === li ? 600 : 400,
                      transition: 'all .2s',
                      whiteSpace: 'normal', wordBreak: 'break-word', overflowWrap: 'anywhere', lineHeight: 1.45,
                      minWidth: 0,
                    }}>
                      <div style={{ fontSize: 15, marginBottom: 4, fontWeight: 600 }}>{li + 1}</div>
                      {lbl}
                    </button>
                  ))}
                </div>
              )}
            </div>
            );
          })}
        </div>

        <div style={{ marginTop: 24, padding: '12px 16px', background: `${primary}08`, borderRadius: 4, fontSize: 12, color: '#4A5A78', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Icon name="check" size={14} color={primary}/>
          每道题作答后自动暂存在本机 · 已答 {answered} / {demoTotal} 题
        </div>
        {submitErrorBox}
      </div>

      <StepActions
        onBack={onBack}
        onNext={() => {
          // 基本信息不完整（如量表后来新增了必填项）时先回去补填，不提交
          if (hasDemographics && !demographicsComplete) {
            goToPhase('demographics');
            return;
          }
          onSubmit();
        }}
        nextDisabled={!isComplete || submitting}
        primary={primary}
        backLabel="暂存并返回"
        nextLabel={submitting ? '提交中…' : nextLabel}
      />
    </div>
  );
};

function renderScaleResultBody(result, primary, accent) {
  if (!result || typeof result !== 'object') {
    return (
      <p style={{ margin: 0, fontSize: 14, color: '#4A5A78', lineHeight: 1.8 }}>
        已成功提交本量表。详细解读可在管理端量表结果中查看。
      </p>
    );
  }

  if (result.type === 'match') {
    return (
      <div>
        <div style={{ fontSize: 28, fontWeight: 700, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>
          {result.title || result.matchTitle || '匹配结果'}
        </div>
        {result.description || result.matchDescription ? (
          <p style={{ margin: '14px 0 0', fontSize: 15, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap' }}>
            {result.description || result.matchDescription}
          </p>
        ) : null}
        {result.shareText ? (
          <div style={{ marginTop: 18, padding: '12px 14px', background: `${primary}08`, borderRadius: 6, fontSize: 13, color: primary, lineHeight: 1.7 }}>
            {result.shareText}
          </div>
        ) : null}
      </div>
    );
  }

  if (result.type === 'sum') {
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 48, fontWeight: 700, color: primary, fontFamily: '"Noto Serif SC", serif', lineHeight: 1 }}>
            {result.totalScore ?? '—'}
          </div>
          {result.level ? (
            <span style={{ fontSize: 15, fontWeight: 600, color: accent || primary }}>{result.level}</span>
          ) : null}
        </div>
        {result.summary ? (
          <p style={{ margin: '16px 0 0', fontSize: 14, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap' }}>
            {result.summary}
          </p>
        ) : null}
      </div>
    );
  }

  if (result.type === 'dimension' && Array.isArray(result.dimensions)) {
    return (
      <div>
        {result.summary ? (
          <p style={{ margin: '0 0 18px', fontSize: 14, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap' }}>
            {result.summary}
          </p>
        ) : null}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {result.dimensions.map((dim, index) => (
            <div key={dim.id || dim.name || index} style={{ padding: '14px 16px', background: '#FBFAF7', borderRadius: 6 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center' }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: '#0F2E5F' }}>{dim.title || dim.name || `维度 ${index + 1}`}</div>
                <div style={{ fontSize: 16, fontWeight: 700, color: primary }}>{dim.score ?? dim.average ?? '—'}</div>
              </div>
              {dim.level ? <div style={{ marginTop: 6, fontSize: 12, color: '#8B96A8' }}>{dim.level}</div> : null}
              {dim.description ? (
                <p style={{ margin: '8px 0 0', fontSize: 13, color: '#4A5A78', lineHeight: 1.75, whiteSpace: 'pre-wrap' }}>{dim.description}</p>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <p style={{ margin: 0, fontSize: 14, color: '#4A5A78', lineHeight: 1.8, whiteSpace: 'pre-wrap' }}>
      {typeof result.summary === 'string' ? result.summary : '本量表已提交完成。'}
    </p>
  );
}

const StepScaleResult = ({ scale, report, primary, primaryDark, accent, onBack }) => {
  const title = report?.assessmentTitle || scale?.name || '量表结果';
  const subtitle = report?.assessmentSubtitle || scale?.subtitle || '';
  const result = report?.result;

  return (
    <div style={{ maxWidth: 900, margin: '0 auto' }}>
      <div style={{
        background: `linear-gradient(135deg, ${primary} 0%, ${primaryDark} 100%)`,
        borderRadius: 8, padding: '36px 40px', color: '#fff', position: 'relative', overflow: 'hidden',
      }}>
        <div style={{ fontSize: 12, opacity: 0.8, letterSpacing: 1, marginBottom: 10 }}>SCALE RESULT · 量表结果</div>
        <h1 style={{
          margin: 0, fontFamily: '"Noto Serif SC", serif', fontSize: 32, fontWeight: 700,
          letterSpacing: 1, lineHeight: 1.35, wordBreak: 'break-word',
        }}>
          {title}
        </h1>
        {subtitle ? <p style={{ margin: '10px 0 0', fontSize: 14, opacity: 0.88, lineHeight: 1.7 }}>{subtitle}</p> : null}
      </div>

      <div style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 20, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
        {scale?.reportIntro ? (
          <div style={{ marginBottom: 20, padding: '14px 16px', background: `${primary}08`, borderRadius: 6, fontSize: 13, color: '#4A5A78', lineHeight: 1.75, whiteSpace: 'pre-wrap' }}>
            {scale.reportIntro}
          </div>
        ) : null}
        {report?.resultSummary && !result ? (
          <p style={{ margin: '0 0 16px', fontSize: 14, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap' }}>
            {report.resultSummary}
          </p>
        ) : null}
        {renderScaleResultBody(result, primary, accent)}
        <p style={{ margin: '24px 0 0', fontSize: 12, color: '#8B96A8', lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
          {scale?.disclaimer || '本结果仅供参考，不作为临床诊断依据。'}
        </p>
      </div>

      <div style={{ marginTop: 28, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={onBack}
          style={{
            background: '#fff', border: '1.5px solid #D0D6E0', color: '#1A2846',
            padding: '12px 22px', borderRadius: 4, fontSize: 14, cursor: 'pointer', fontWeight: 500,
          }}
        >
          ← 返回量表选择
        </button>
      </div>
    </div>
  );
};

// ==================== Step 5: 完成提交 ====================
const StepComplete = ({ primary, primaryDark, accent, onNext, canProceed, error, onRetry }) => {
  React.useEffect(() => {
    if (!canProceed) return undefined;
    const t = setTimeout(onNext, error ? 1600 : 3000);
    return () => clearTimeout(t);
  }, [canProceed, onNext, error]);

  return (
    <div style={{ textAlign: 'center', paddingTop: 80, paddingBottom: 80 }}>
      {/* 圆环动画 */}
      <div style={{ position: 'relative', width: 140, height: 140, margin: '0 auto 32px' }}>
        <div style={{
          position: 'absolute', inset: 0, borderRadius: '50%',
          background: `linear-gradient(135deg, ${primary}, ${primaryDark})`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          boxShadow: `0 20px 40px -10px ${primary}66`,
        }}>
          <Icon name="check" size={64} color="#fff"/>
        </div>
        <div style={{
          position: 'absolute', inset: -12, borderRadius: '50%',
          border: `2px solid ${primary}30`,
          animation: 'onbPulse 2s ease-out infinite',
        }}/>
      </div>

      <h1 className="gxa-step-intro-title" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 42, fontWeight: 700, color: '#0F2E5F', margin: 0, letterSpacing: 2, wordBreak: 'break-word', overflowWrap: 'anywhere', padding: '0 12px' }}>
        测评已完成，感谢你的信任
      </h1>
      <p style={{ fontSize: 16, color: '#4A5A78', margin: '16px 0 8px', lineHeight: 1.8 }}>
        {error
          ? '真实答卷未能保存到服务器，正在生成模拟报告预览……'
          : (canProceed ? '你的心理档案正在生成中，请稍候……' : '正在保存你的量表结果，请稍候……')}
      </p>
      <p style={{ fontSize: 13, color: error ? '#C8161D' : '#8B96A8' }}>
        {error
          ? `保存未成功：${error}。不影响查看模拟结果。`
          : '通常需要 3-5 秒 · 报告将展示模拟维度图表与建议'}
      </p>

      {/* Loading 进度条 */}
      <div style={{ maxWidth: 380, margin: '32px auto 0', height: 4, background: '#E8ECF3', borderRadius: 2, overflow: 'hidden' }}>
        <div style={{
          height: '100%', background: `linear-gradient(90deg, ${primary}, ${primaryDark})`,
          animation: 'onbProgress 3s ease-out forwards',
        }}/>
      </div>

      <style>{`
        @keyframes onbPulse {
          0% { transform: scale(1); opacity: 1; }
          100% { transform: scale(1.15); opacity: 0; }
        }
        @keyframes onbProgress {
          0% { width: 0%; }
          100% { width: 100%; }
        }
      `}</style>
    </div>
  );
};

// ==================== 报告可视化（按量表类型选择方案，见 lib/report-visual-model） ====================
const SERIF = '"Noto Serif SC", serif';

const ZJ_TONES = {
  good: { color: '#22A879', soft: '#22A87916', text: '#167A57' },
  mild: { color: '#E0A528', soft: '#E0A5281C', text: '#8F6510' },
  moderate: { color: '#E07B39', soft: '#E07B391A', text: '#A4501C' },
  severe: { color: '#C8161D', soft: '#C8161D14', text: '#9C1218' },
};

function toneStyle(tone, primary) {
  if (tone && ZJ_TONES[tone]) return ZJ_TONES[tone];
  return { color: primary, soft: `${primary}14`, text: primary };
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function bandRangeText(band) {
  return band.min === band.max
    ? formatVisualScore(band.min)
    : `${formatVisualScore(band.min)}–${formatVisualScore(band.max)}`;
}

function bandSentence(item) {
  const band = bandForScore(item.score, item.bands);
  if (!band || item.bands.length < 2) return '';
  return `处于「${band.level}」区间（${bandRangeText(band)} 分）`;
}

function bandSegments(item) {
  const span = item.max - item.min || 1;
  return item.bands.map((band, index) => {
    const next = item.bands[index + 1];
    const start = clamp01((band.min - item.min) / span);
    const end = Math.max(start, clamp01(((next ? next.min : item.max) - item.min) / span));
    return { band, start, end };
  });
}

function reportImageUrl(source) {
  const value = String(source || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value) || value.startsWith('/static/') || value.startsWith('data:')) return value;
  return '';
}

function formatReportTime() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

function formatReportNo(publicId) {
  if (publicId) return String(publicId);
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `RPT-${y}${m}${d}`;
}

const DEFAULT_SUGGESTION_CARDS = [
    {
      icon: 'clock',
    title: '关注当下状态',
    desc: '建议结合近期作息、压力与情绪变化进行自我观察，如困扰持续可使用 EAP 资源。',
      action: '查看自我调节建议',
    },
    {
      icon: 'group',
      title: '主动建立支持网络',
    desc: '建议与信任的人保持沟通，或在需要时预约 EAP 咨询，扩展可求助的支持网络。',
      action: '查看近期活动',
    },
    {
      icon: 'sparkle',
    title: '持续关照自己',
    desc: '保持对内在感受的关注，在忙碌中给自己留出喘息与恢复的空间。',
    action: '了解更多',
  },
];

/** 建议卡片：优先取需要关注的维度/总分里配置的建议，不够再补通用建议。 */
function buildSuggestionCards(model) {
  const icons = ['clock', 'group', 'sparkle'];
  const cards = [];
  const push = (title, desc, action = '了解更多') => {
    const text = String(desc || '').trim();
    if (!text || cards.length >= 3 || cards.some((card) => card.desc === text)) return;
    cards.push({ icon: icons[cards.length], title, desc: text, action });
  };
  if (model) {
    const rank = (tone) => ({ severe: 3, moderate: 2, mild: 1 }[tone] || 0);
    const scored = [];
    if (model.hero) scored.push(model.hero);
    for (const group of model.groups) {
      for (const item of group.items) {
        scored.push(item);
        for (const child of item.children) scored.push(child);
      }
    }
    const ordered = [...scored].sort((a, b) => rank(b.tone) - rank(a.tone));
    for (const item of ordered) {
      for (const tip of item.suggestions) {
        push(item === model.hero ? '整体建议' : `关于${item.title}`, tip);
      }
    }
    if (model.match) {
      for (const tip of model.match.suggestions) push(`关于${model.match.title}`, tip);
    }
    const focus = ordered.find((item) => rank(item.tone) >= 2 && item !== model.hero);
    if (focus) {
      push(
        `关注${focus.title}`,
        focus.description || `本次测评中${focus.title}相对需要关注，建议先观察作息、压力与支持系统，必要时使用 EAP 资源。`,
        '查看自我调节建议',
      );
    }
  }
  for (const card of DEFAULT_SUGGESTION_CARDS) {
    push(card.title, card.desc, card.action);
  }
  return cards.slice(0, 3);
}

/** 横向区间刻度：分段色带 + 当前位置 + 参考界值。 */
const ZjBandScale = ({ item, primary }) => {
  const tone = toneStyle(item.tone, primary);
  const span = item.max - item.min || 1;
  const segments = bandSegments(item);
  const active = bandForScore(item.score, item.bands);
  return (
    <div>
      <div style={{ position: 'relative', paddingTop: 12 }}>
        <div style={{ position: 'relative', height: 10, borderRadius: 5, background: '#EEF1F6', overflow: 'hidden' }}>
          {segments.length > 1 ? segments.map(({ band, start, end }) => (
            <div
              key={`${band.min}-${band.max}`}
              style={{
                position: 'absolute', top: 0, bottom: 0,
                left: `${start * 100}%`, width: `${(end - start) * 100}%`,
                background: toneStyle(band.tone, primary).color,
                opacity: band === active ? 0.95 : 0.25,
                borderRight: '2px solid #fff',
              }}
            />
          )) : (
            <div style={{ width: `${item.ratio * 100}%`, height: '100%', background: tone.color, borderRadius: 5, transition: 'width .8s ease' }}/>
          )}
          {item.markers.map((marker) => (
            <div
              key={marker.label}
              title={marker.label}
              style={{
                position: 'absolute', top: 0, bottom: 0, width: 2,
                left: `${clamp01((marker.value - item.min) / span) * 100}%`,
                background: 'rgba(15,46,95,.55)',
              }}
            />
          ))}
        </div>
        <div style={{
          position: 'absolute', top: 0, left: `${item.ratio * 100}%`, transform: 'translateX(-50%)',
          width: 0, height: 0, borderLeft: '6px solid transparent', borderRight: '6px solid transparent',
          borderTop: `8px solid ${tone.color}`,
        }}/>
      </div>
      {segments.length > 1 ? (
        <div style={{ position: 'relative', height: 34, marginTop: 6, fontSize: 11, color: '#8B96A8' }}>
          {segments.map(({ band, start, end }) => (
            <div
              key={`${band.level}-${band.min}`}
              title={`${band.level} ${bandRangeText(band)}`}
              style={{
                position: 'absolute', top: 0, left: `${start * 100}%`, width: `${(end - start) * 100}%`,
                textAlign: 'center', overflow: 'hidden', padding: '0 2px', boxSizing: 'border-box',
                color: band === active ? toneStyle(band.tone, primary).text : '#8B96A8',
                fontWeight: band === active ? 600 : 400,
              }}
            >
              <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{band.level}</div>
              {end - start >= 0.12 ? (
                <div style={{ whiteSpace: 'nowrap', fontSize: 10, opacity: 0.85 }}>{bandRangeText(band)}</div>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 11, color: '#8B96A8' }}>
          <span>{formatVisualScore(item.min)}</span>
          <span>{formatVisualScore(item.max)}</span>
        </div>
      )}
      {item.markers.length ? (
        <div style={{ fontSize: 11, color: '#8B96A8', marginTop: 4 }}>
          {item.markers.map((marker) => marker.label).join(' · ')}
        </div>
      ) : null}
    </div>
  );
};

const ZjSuggestionList = ({ items, primary }) => (items.length ? (
  <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
    {items.map((tip, index) => (
      <li key={`${index}-${tip}`} style={{ display: 'flex', gap: 10, fontSize: 13, color: '#4A5A78', lineHeight: 1.75 }}>
        <span style={{
          flexShrink: 0, width: 20, height: 20, marginTop: 2, borderRadius: '50%',
          background: `${primary}14`, color: primary, fontSize: 11, fontWeight: 700,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>{index + 1}</span>
        <span style={{ wordBreak: 'break-word' }}>{tip}</span>
      </li>
    ))}
  </ul>
) : null);

/** 总分 / 求和得分的解读面板。 */
const ZjScorePanel = ({ item, title, primary }) => {
  const sentence = bandSentence(item);
  return (
    <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>{title}</h3>
          {sentence ? <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 0' }}>{sentence}</p> : null}
        </div>
        {item.level ? (
          <span style={{ fontSize: 13, fontWeight: 600, color: toneStyle(item.tone, primary).text, background: toneStyle(item.tone, primary).soft, padding: '4px 12px', borderRadius: 4 }}>
            {item.level}
          </span>
        ) : null}
      </div>
      {item.bands.length > 1 || item.markers.length ? (
        <div style={{ marginTop: 18 }}><ZjBandScale item={item} primary={primary}/></div>
      ) : null}
      {item.intro ? (
        <div style={{ marginTop: 14, padding: '10px 12px', background: '#F5F7FA', borderRadius: 4, fontSize: 12, color: '#4A5A78', lineHeight: 1.7 }}>{item.intro}</div>
      ) : null}
      {item.description ? (
        <p style={{ margin: '16px 0 0', fontSize: 14, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{item.description}</p>
      ) : null}
      <ZjSuggestionList items={item.suggestions} primary={primary}/>
    </div>
  );
};

/** 维度详情（子维度嵌套展示）。 */
const ZjDimensionCard = ({ item, primary, depth = 0 }) => {
  const tone = toneStyle(item.tone, primary);
  const sentence = bandSentence(item);
  return (
    <div
      id={`zj-dim-${item.id}`}
      style={{
        padding: depth ? '14px 16px' : '18px 0',
        borderBottom: depth ? 'none' : '1px solid #F0EBE0',
        borderLeft: depth ? `3px solid ${tone.color}` : 'none',
        background: depth ? '#FBFAF7' : 'transparent',
        borderRadius: depth ? 6 : 0,
        marginTop: depth ? 12 : 0,
        scrollMarginTop: 96,
      }}
    >
      <div className="gxa-report-dim-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          {depth ? <div style={{ fontSize: 11, color: '#8B96A8', marginBottom: 2 }}>子维度</div> : null}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: depth ? 14 : 16, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF, wordBreak: 'break-word' }}>{item.title}</span>
            {item.level ? (
              <span style={{ fontSize: 11, color: tone.text, background: tone.soft, padding: '2px 8px', borderRadius: 3 }}>{item.level}</span>
            ) : null}
          </div>
          {sentence ? <div style={{ fontSize: 12, color: '#8B96A8', marginTop: 4 }}>{sentence}</div> : null}
        </div>
        <div style={{ textAlign: 'right', flexShrink: 0, whiteSpace: 'nowrap' }}>
          <span style={{ fontSize: 22, fontWeight: 700, color: tone.color, fontFamily: SERIF }}>{formatVisualScore(item.score)}</span>
          <span style={{ fontSize: 12, color: '#8B96A8' }}> / {formatVisualScore(item.max)}</span>
        </div>
      </div>
      <div style={{ marginTop: 10 }}><ZjBandScale item={item} primary={primary}/></div>
      {item.intro ? (
        <div style={{ marginTop: 10, padding: '10px 12px', background: '#F5F7FA', borderRadius: 4, fontSize: 12, color: '#4A5A78', lineHeight: 1.7 }}>{item.intro}</div>
      ) : null}
      {item.description ? (
        <p style={{ margin: '10px 0 0', fontSize: 13, color: '#4A5A78', lineHeight: 1.8, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{item.description}</p>
      ) : null}
      <ZjSuggestionList items={item.suggestions} primary={primary}/>
      {item.children.map((child) => (
        <ZjDimensionCard key={child.id} item={child} primary={primary} depth={depth + 1}/>
      ))}
    </div>
  );
};

/** 维度条形对比（维度少于 3 个，或 CBCL 这类需要看界值的量表）。 */
const ZjBars = ({ items, primary }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
    {items.map((item) => {
      const tone = toneStyle(item.tone, primary);
      const span = item.max - item.min || 1;
      return (
        <a key={item.id} href={`#zj-dim-${item.id}`} style={{ textDecoration: 'none', color: 'inherit', display: 'block' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 6 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: '#0F2E5F', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
            <span style={{ flexShrink: 0, fontSize: 12, color: '#8B96A8', whiteSpace: 'nowrap' }}>
              <b style={{ fontSize: 16, color: tone.color, fontFamily: SERIF }}>{formatVisualScore(item.score)}</b> / {formatVisualScore(item.max)}
              {item.level ? (
                <span style={{ marginLeft: 8, color: tone.text, background: tone.soft, padding: '1px 6px', borderRadius: 3 }}>{item.level}</span>
              ) : null}
            </span>
          </div>
          <div style={{ position: 'relative', height: 8, borderRadius: 4, background: '#EEF1F6', overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(clamp01(item.ratio) * 100, 4)}%`, height: '100%', background: tone.color, borderRadius: 4, transition: 'width .8s ease' }}/>
            {item.markers.map((marker) => (
              <div
                key={marker.label}
                title={marker.label}
                style={{ position: 'absolute', top: 0, bottom: 0, width: 2, left: `${clamp01((marker.value - item.min) / span) * 100}%`, background: 'rgba(15,46,95,.55)' }}
              />
            ))}
          </div>
        </a>
      );
    })}
  </div>
);

/** 二维象限（PBI：关爱 × 控制）。 */
const ZjQuadrant = ({ quadrant, primary }) => {
  const size = 240;
  const pad = 30;
  const plot = size - pad * 2;
  const xAt = (value) => pad + clamp01((value - quadrant.x.min) / (quadrant.x.max - quadrant.x.min)) * plot;
  const yAt = (value) => size - pad - clamp01((value - quadrant.y.min) / (quadrant.y.max - quadrant.y.min)) * plot;
  const point = { x: xAt(quadrant.x.score), y: yAt(quadrant.y.score) };
  const labels = [
    { text: quadrant.cells.lowHigh, x: pad + 6, y: pad + 16, anchor: 'start' },
    { text: quadrant.cells.highHigh, x: size - pad - 6, y: pad + 16, anchor: 'end' },
    { text: quadrant.cells.lowLow, x: pad + 6, y: size - pad - 8, anchor: 'start' },
    { text: quadrant.cells.highLow, x: size - pad - 6, y: size - pad - 8, anchor: 'end' },
  ];
  return (
    <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)', minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>{quadrant.title}</h3>
        <span style={{ fontSize: 12, fontWeight: 600, color: primary, background: `${primary}12`, padding: '3px 10px', borderRadius: 3 }}>{quadrant.result}</span>
      </div>
      <svg viewBox={`0 0 ${size} ${size}`} style={{ width: '100%', maxWidth: 280, height: 'auto', display: 'block', margin: '12px auto 0' }} role="img" aria-label={`${quadrant.title}：${quadrant.result}`}>
        <rect x={pad} y={pad} width={plot} height={plot} rx={8} fill="#FBFAF7" stroke="#E8ECF3"/>
        <line x1={xAt(quadrant.x.high)} x2={xAt(quadrant.x.high)} y1={pad} y2={size - pad} stroke={primary} strokeOpacity={0.5} strokeDasharray="4 4"/>
        <line x1={pad} x2={size - pad} y1={yAt(quadrant.y.high)} y2={yAt(quadrant.y.high)} stroke={primary} strokeOpacity={0.5} strokeDasharray="4 4"/>
        <line x1={xAt(quadrant.x.low)} x2={xAt(quadrant.x.low)} y1={pad} y2={size - pad} stroke="#8B96A8" strokeOpacity={0.45} strokeDasharray="2 4"/>
        <line x1={pad} x2={size - pad} y1={yAt(quadrant.y.low)} y2={yAt(quadrant.y.low)} stroke="#8B96A8" strokeOpacity={0.45} strokeDasharray="2 4"/>
        {labels.map((label) => (
          <text key={label.text} x={label.x} y={label.y} textAnchor={label.anchor} fontSize="12"
            fontWeight={label.text === quadrant.result ? 700 : 400}
            fill={label.text === quadrant.result ? primary : '#8B96A8'}>{label.text}</text>
        ))}
        <circle cx={point.x} cy={point.y} r="12" fill={primary} opacity="0.15"/>
        <circle cx={point.x} cy={point.y} r="6" fill={primary} stroke="#fff" strokeWidth="2"/>
        <text x={size / 2} y={size - 8} textAnchor="middle" fontSize="11" fill="#8B96A8">
          {quadrant.x.label} {formatVisualScore(quadrant.x.score)} / {quadrant.x.max} →
        </text>
        <text x={12} y={size / 2} textAnchor="middle" fontSize="11" fill="#8B96A8" transform={`rotate(-90 12 ${size / 2})`}>
          {quadrant.y.label} {formatVisualScore(quadrant.y.score)} / {quadrant.y.max} →
        </text>
      </svg>
      <div style={{ marginTop: 6, textAlign: 'center', fontSize: 11, color: '#8B96A8' }}>虚线为高分界值，点线为低分界值</div>
    </div>
  );
};

/** AAS 依恋类型：亲近 × 焦虑 的 2×2 示意。 */
const ZjMatchMap = ({ map, primary }) => {
  const ordered = [...map.cells].sort((a, b) => b.row - a.row || a.column - b.column);
  return (
    <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
      <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>类型位置</h3>
      <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 18px' }}>横向为{map.xLabel}，纵向为{map.yLabel}</p>
      <div style={{ display: 'flex', gap: 12, maxWidth: 520 }}>
        <div style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)', fontSize: 11, color: '#8B96A8', textAlign: 'center' }}>{map.yLabel} 低 → 高</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {ordered.map((cell) => (
              <div key={cell.id} style={{
                minHeight: 84, borderRadius: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                border: `1.5px solid ${cell.active ? primary : '#E8ECF3'}`,
                background: cell.active ? `${primary}10` : '#FBFAF7',
              }}>
                <span style={{ fontSize: 15, fontFamily: SERIF, fontWeight: cell.active ? 700 : 500, color: cell.active ? primary : '#8B96A8' }}>{cell.title}</span>
                {cell.active ? (
                  <span style={{ marginTop: 6, fontSize: 11, color: '#fff', background: primary, padding: '2px 8px', borderRadius: 10 }}>你的类型</span>
                ) : null}
              </div>
            ))}
          </div>
          <div style={{ marginTop: 8, textAlign: 'center', fontSize: 11, color: '#8B96A8' }}>{map.xLabel} 低 → 高</div>
        </div>
      </div>
    </div>
  );
};

// ==================== Step 6: 报告预览（真实计分结果） ====================
const StepReport = ({
  report,
  scale,
  scales,
  assessmentCount,
  questionCount,
  primary,
  primaryDark,
  accent,
  warm,
  companyName,
  siteName,
  homeHref,
  submitError,
  resultPageIndex = 0,
  resultPageTotal = 1,
  onPrevResult,
  onNextResult,
  onDownload,
  downloadState = { busy: false, message: '', error: false },
  downloadScope = 'single',
  onBack,
}) => {
  const result = report?.result && typeof report.result === 'object' ? report.result : null;
  // 按人口学计分方案计分的答卷用实际使用的计分结构，区间、维度与计分一致
  const structure = report?.reportStructure || scale?.report || null;
  const model = React.useMemo(
    () => (result ? buildReportVisualModel(structure || {}, result) : null),
    [result, structure],
  );
  const isMatch = model?.kind === 'match';
  const match = model?.match || null;
  const hero = model?.hero || null;
  const topItems = model ? model.groups.flatMap((group) => group.items) : [];
  const concernCount = topItems.filter((item) => item.tone === 'moderate' || item.tone === 'severe').length;
  let ring = null;
  if (hero) {
    ring = {
      progress: hero.ratio * 100,
      value: formatVisualScore(hero.score),
      caption: model.kind === 'score' ? '量表总分' : (hero.title || '总分'),
      sub: `满分 ${formatVisualScore(hero.max)}`,
      level: hero.level || '—',
    };
  } else if (topItems.length) {
    ring = {
      progress: ((topItems.length - concernCount) / topItems.length) * 100,
      value: String(concernCount),
      caption: '需关注维度',
      sub: `共 ${topItems.length} 个维度`,
      level: concernCount ? '建议关注' : '整体平稳',
    };
  }
  const radarItems = model?.overview === 'radar' ? model.radar : [];
  const barItems = model?.overview === 'bars' ? model.bars : [];
  const suggestions = buildSuggestionCards(model);
  const reportNo = formatReportNo(report?.publicId);
  const reportTime = formatReportTime();
  const title = report?.assessmentTitle || scale?.name || '你的心理测评报告';
  const subtitle = report?.assessmentSubtitle || scale?.subtitle || '';
  // 固定量表（PBI/CBCL/暗黑人格）自带综述；没有计分结果时退回服务端摘要
  const summaryText = model ? model.summary : (report?.resultSummary || '');
  const matchImage = reportImageUrl(match?.image);

  const showResultPager = resultPageTotal > 1
    && (typeof onPrevResult === 'function' || typeof onNextResult === 'function');

  return (
    <div className="gxa-report-page" style={{ maxWidth: 1080, margin: '0 auto', width: '100%', boxSizing: 'border-box', overflowX: 'hidden' }}>
      {submitError ? (
        <div className="gxa-report-alert" style={{ marginBottom: 16, padding: '14px 18px', background: '#FFF6F4', border: '1px solid #F3C6C2', borderRadius: 6, color: '#8A2F2A', fontSize: 13, lineHeight: 1.7, wordBreak: 'break-word' }}>
          真实答卷未能完整保存到服务器（{submitError}）。若下方有结果，仍来自本次计分返回。
        </div>
      ) : null}

      {showResultPager ? (
        <div
          className="gxa-report-pager"
          style={{
            marginBottom: 16, padding: '14px 18px', borderRadius: 8,
            background: '#fff', border: '1px solid #E8ECF3',
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
            boxSizing: 'border-box', width: '100%',
          }}
        >
          <button
            type="button"
            className="gxa-report-pager-btn"
            onClick={onPrevResult}
            disabled={resultPageIndex <= 0 || typeof onPrevResult !== 'function'}
            style={{
              background: resultPageIndex <= 0 ? '#F5F7FA' : '#fff',
              color: resultPageIndex <= 0 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '10px 16px', borderRadius: 4, fontSize: 14, cursor: resultPageIndex <= 0 ? 'not-allowed' : 'pointer',
            }}
          >
            ← 上一张结果
          </button>
          <div
            className="gxa-report-pager-name"
            style={{
              fontSize: 14, color: '#0F2E5F', fontWeight: 600, textAlign: 'center',
              flex: 1, minWidth: 0, maxWidth: '100%',
              wordBreak: 'break-word', overflowWrap: 'anywhere',
            }}
          >
            作答结果 {resultPageIndex + 1} / {resultPageTotal}
            {scale?.name ? (
              <span style={{
                display: 'block', marginTop: 4, fontSize: 13, fontWeight: 500, color: '#4A5A78',
                lineHeight: 1.45, wordBreak: 'break-word', overflowWrap: 'anywhere',
              }}>
                {scale.name}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            className="gxa-report-pager-btn"
            onClick={onNextResult}
            disabled={resultPageIndex >= resultPageTotal - 1 || typeof onNextResult !== 'function'}
            style={{
              background: resultPageIndex >= resultPageTotal - 1 ? '#F5F7FA' : '#fff',
              color: resultPageIndex >= resultPageTotal - 1 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '10px 16px', borderRadius: 4, fontSize: 14,
              cursor: resultPageIndex >= resultPageTotal - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            下一张结果 →
          </button>
        </div>
      ) : null}

      <div className="gxa-report-banner" style={{ background: `linear-gradient(135deg, ${primary} 0%, ${primaryDark} 100%)`, borderRadius: 8, padding: '44px 44px', color: '#fff', position: 'relative', overflow: 'hidden' }}>
        <div style={{ position: 'absolute', top: -80, right: -80, width: 300, height: 300, borderRadius: '50%', background: 'rgba(255,255,255,.05)' }}/>
        <div style={{ position: 'absolute', top: -120, right: -120, width: 400, height: 400, borderRadius: '50%', border: '1px solid rgba(255,255,255,.08)' }}/>

        <div className="gxa-report-hero" style={{ position: 'relative', display: 'grid', gridTemplateColumns: (ring || matchImage) ? '1fr auto' : '1fr', gap: 40, alignItems: 'center' }}>
          <div className="gxa-report-hero-copy" style={{ minWidth: 0 }}>
            <div className="gxa-report-kicker" style={{ fontSize: 12, opacity: .8, letterSpacing: 1, marginBottom: 12, wordBreak: 'break-word' }}>YOUR PSYCHOLOGICAL BASELINE · 测评报告</div>
            <h1 className="gxa-report-title" style={{ fontFamily: SERIF, fontSize: 36, fontWeight: 700, margin: 0, letterSpacing: 1, lineHeight: 1.35, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
              {isMatch ? (match?.title || title) : title}
            </h1>
            <div className="gxa-report-sub" style={{ opacity: .85, fontSize: 18, fontWeight: 500, marginTop: 10, lineHeight: 1.55, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
              {isMatch ? title : (subtitle || (hero?.level ? `结果等级：${hero.level}` : '基于本次真实作答生成'))}
              <span className="gxa-report-sub-sep"> · </span>
              <span className="gxa-report-no">报告编号 {reportNo}</span>
            </div>
            <div className="gxa-report-meta" style={{ display: 'flex', gap: 16, marginTop: 24, fontSize: 13, opacity: .85, flexWrap: 'wrap' }}>
              <span>生成于 {reportTime}</span>
              <span className="gxa-report-meta-dot">·</span>
              <span>基于 {assessmentCount} 个量表 · {questionCount} 项作答</span>
              <span className="gxa-report-meta-dot">·</span>
              <span>分数与解读来自本次真实计分</span>
            </div>
          </div>

          {ring ? (
            <div className="gxa-report-score" style={{ position: 'relative', width: 168, height: 168, flexShrink: 0 }}>
            <svg viewBox="0 0 160 160" style={{ width: '100%', height: '100%' }}>
              <circle cx="80" cy="80" r="66" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="10"/>
              <circle cx="80" cy="80" r="66" fill="none" stroke="#fff" strokeWidth="10"
                  strokeDasharray={`${(clamp01(ring.progress / 100)) * 414.7} 414.7`}
                  strokeLinecap="round" transform="rotate(-90 80 80)"
                  style={{ transition: 'stroke-dasharray 1s ease' }}/>
            </svg>
              <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
                <div style={{ fontSize: 11, opacity: .8, letterSpacing: 1, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ring.caption}</div>
                <div className="gxa-report-score-num" style={{ fontSize: 40, fontWeight: 700, fontFamily: SERIF, lineHeight: 1.1, marginTop: 2 }}>{ring.value}</div>
                <div style={{ fontSize: 11, opacity: .75 }}>{ring.sub}</div>
                <div style={{ fontSize: 11, marginTop: 5, background: 'rgba(255,255,255,.18)', padding: '2px 10px', borderRadius: 3, maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ring.level}</div>
            </div>
          </div>
          ) : matchImage ? (
            <div className="gxa-report-score" style={{ width: 168, height: 168, borderRadius: 12, overflow: 'hidden', border: '3px solid rgba(255,255,255,.35)', flexShrink: 0 }}>
              <img src={matchImage} alt={match?.title || ''} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}/>
            </div>
          ) : null}
        </div>
      </div>

      {summaryText ? (
        <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 24, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)', fontSize: 14, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap', wordBreak: 'break-word', borderLeft: `3px solid ${primary}` }}>
          {summaryText}
        </div>
      ) : null}

      {model?.kind === 'score' && hero ? (
        <ZjScorePanel item={hero} title="结果解读" primary={primary}/>
      ) : null}

      {model?.quadrants?.length ? (
        <div className="gxa-report-grid" style={{ display: 'grid', gridTemplateColumns: model.quadrants.length > 1 ? '1fr 1fr' : '1fr', gap: 24, marginTop: 24 }}>
          {model.quadrants.map((quadrant) => (
            <ZjQuadrant key={quadrant.id} quadrant={quadrant} primary={primary}/>
          ))}
                  </div>
      ) : null}

      {radarItems.length >= 3 ? (
        <div className="gxa-report-grid" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 24, marginTop: 24 }}>
          <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, boxShadow: '0 2px 20px rgba(15,46,95,.04)', minWidth: 0, overflow: 'hidden' }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>心理画像</h3>
            <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 20px' }}>各维度得分在其满分中的位置</p>
            <div className="gxa-report-radar">
              <RadarChart items={radarItems} primary={primary}/>
                </div>
              </div>
          <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, boxShadow: '0 2px 20px rgba(15,46,95,.04)', minWidth: 0 }}>
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>维度一览</h3>
            <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 20px' }}>点击查看对应维度的详细解读</p>
            <ZjBars items={radarItems} primary={primary}/>
          </div>
        </div>
      ) : null}

      {barItems.length ? (
        <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>维度对比</h3>
          <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 20px' }}>条形长度为得分在该维度满分中的位置，竖线为参考界值</p>
          <ZjBars items={barItems} primary={primary}/>
        </div>
      ) : null}

      {model?.kind === 'profile' && model.groups.length ? (
        <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>
            {topItems.length > 1 ? '各维度详解' : '结果详解'}
          </h3>
          <p style={{ fontSize: 13, color: '#4A5A78', margin: '6px 0 8px' }}>分数、所处区间与解读均来自本次真实作答</p>
          {model.groups.map((group, index) => (
            <div key={`${group.title}-${index}`}>
              {group.title ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '22px 0 4px' }}>
                  <span style={{ width: 4, height: 16, borderRadius: 2, background: primary }}/>
                  <span style={{ fontSize: 15, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>{group.title}</span>
              </div>
              ) : null}
              {group.items.map((item) => (
                <ZjDimensionCard key={item.id} item={item} primary={primary}/>
            ))}
            </div>
          ))}
        </div>
      ) : null}

      {/* 总分单独放最后；未配置总分时不显示 */}
      {model?.kind === 'profile' && hero ? (
        <ZjScorePanel item={hero} title={`${hero.title || '总分'}解读`} primary={primary}/>
      ) : null}

      {isMatch && match ? (
        <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF }}>结果解读</h3>
          {match.description ? (
            <p style={{ margin: '14px 0 0', fontSize: 15, color: '#4A5A78', lineHeight: 1.85, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {match.description}
            </p>
          ) : null}
          <ZjSuggestionList items={match.suggestions} primary={primary}/>
          {match.shareText ? (
            <div style={{ marginTop: 18, padding: '12px 14px', background: `${primary}08`, borderRadius: 6, fontSize: 13, color: primary, lineHeight: 1.7 }}>
              {match.shareText}
      </div>
          ) : null}
        </div>
      ) : null}

      {isMatch && match?.map ? <ZjMatchMap map={match.map} primary={primary}/> : null}

      {!model ? (
        <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 32, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)', fontSize: 14, color: '#4A5A78', lineHeight: 1.8 }}>
          已成功提交本量表。详细解读可在管理端量表结果中查看，或稍后刷新本页。
                  </div>
      ) : null}

      {Array.isArray(scales) && scales.length > 0 ? (
        <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 24, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)', fontSize: 13, color: '#4A5A78', lineHeight: 1.8, wordBreak: 'break-word' }}>
          本次结果来自：{scales.map((item) => item.name || item.id).filter(Boolean).join('、')}。
                  </div>
      ) : null}

      <div className="gxa-report-panel" style={{ background: '#fff', borderRadius: 8, padding: 40, marginTop: 24, boxShadow: '0 2px 20px rgba(15,46,95,.04)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, flexWrap: 'wrap' }}>
          <Icon name="sparkle" size={22} color={primary}/>
          <h3 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#0F2E5F', fontFamily: SERIF }}>给你的 3 条个性化建议</h3>
                </div>
        <p style={{ fontSize: 13, color: '#4A5A78', margin: '0 0 24px' }}>根据本次测评结果整理的关注重点</p>

        <div className="gxa-report-tips" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20 }}>
          {suggestions.map((s, i) => (
            <div key={i} style={{ padding: 24, background: warm, borderRadius: 6, position: 'relative', minWidth: 0 }}>
              <div style={{ position: 'absolute', top: 20, right: 20, fontSize: 42, opacity: .1, color: primary, fontFamily: SERIF, lineHeight: 1 }}>{i + 1}</div>
              <div style={{ width: 44, height: 44, borderRadius: 8, background: '#fff', color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 16 }}>
                <Icon name={s.icon} size={22}/>
              </div>
              <h4 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0F2E5F', fontFamily: SERIF, wordBreak: 'break-word' }}>{s.title}</h4>
              <p style={{ fontSize: 13, color: '#4A5A78', lineHeight: 1.8, marginTop: 8, marginBottom: 0, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{s.desc}</p>
              </div>
            ))}
          </div>
        </div>

      {showResultPager ? (
                <div style={{
          marginTop: 28, padding: '14px 18px', borderRadius: 8,
          background: '#fff', border: '1px solid #E8ECF3',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
        }}>
          <button
            type="button"
            onClick={onPrevResult}
            disabled={resultPageIndex <= 0 || typeof onPrevResult !== 'function'}
            style={{
              background: resultPageIndex <= 0 ? '#F5F7FA' : '#fff',
              color: resultPageIndex <= 0 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '10px 16px', borderRadius: 4, fontSize: 14, cursor: resultPageIndex <= 0 ? 'not-allowed' : 'pointer',
            }}
          >
            ← 上一张结果
          </button>
          <div style={{ fontSize: 14, color: '#4A5A78', textAlign: 'center', flex: 1 }}>
            {resultPageIndex + 1} / {resultPageTotal}
        </div>
          <button
            type="button"
            onClick={onNextResult}
            disabled={resultPageIndex >= resultPageTotal - 1 || typeof onNextResult !== 'function'}
            style={{
              background: resultPageIndex >= resultPageTotal - 1 ? '#F5F7FA' : '#fff',
              color: resultPageIndex >= resultPageTotal - 1 ? '#A0AAB8' : '#0F2E5F',
              border: '1px solid #E0E4EC',
              padding: '10px 16px', borderRadius: 4, fontSize: 14,
              cursor: resultPageIndex >= resultPageTotal - 1 ? 'not-allowed' : 'pointer',
            }}
          >
            下一张结果 →
          </button>
      </div>
      ) : null}

      <div className="gxa-report-actions" style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 40, flexWrap: 'wrap' }}>
        {typeof onBack === 'function' ? (
          <button
            type="button"
            onClick={onBack}
            style={{ background: '#fff', color: '#0F2E5F', border: '1px solid #E0E4EC', padding: '12px 22px', borderRadius: 4, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxSizing: 'border-box' }}
          >
            ← 返回量表选择
        </button>
        ) : null}
        {typeof onDownload === 'function' ? (
          <button
            type="button"
            onClick={onDownload}
            disabled={downloadState.busy}
            title={downloadScope === 'all' ? '把全部量表的结果合成一份 PDF 下载' : '下载本量表结果 PDF'}
            style={{ background: primary, color: '#fff', border: `1px solid ${primary}`, padding: '12px 22px', borderRadius: 4, fontSize: 14, fontWeight: 600, cursor: downloadState.busy ? 'wait' : 'pointer', opacity: downloadState.busy ? 0.7 : 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, boxSizing: 'border-box', boxShadow: `0 10px 22px -12px ${primary}` }}
          >
            <Icon name="edit" size={14}/> {downloadState.busy ? '正在生成报告…' : '下载完整报告 PDF'}
        </button>
        ) : null}
        <a href={homeHref} style={{ background: '#fff', color: '#0F2E5F', border: '1px solid #E0E4EC', padding: '12px 22px', borderRadius: 4, fontSize: 14, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, textDecoration: 'none', boxSizing: 'border-box' }}>
          返回{siteName}首页 <Icon name="arrow" size={14}/>
        </a>
      </div>
      {downloadState.message ? (
        <div
          role={downloadState.error ? 'alert' : 'status'}
          style={{
            marginTop: 14, padding: '10px 16px', borderRadius: 6, fontSize: 13, lineHeight: 1.7, textAlign: 'center',
            background: downloadState.error ? '#FFF6F4' : '#EEF7F2',
            border: `1px solid ${downloadState.error ? '#F3C6C2' : '#BFE3D0'}`,
            color: downloadState.error ? '#8A2F2A' : '#1F6B4A',
            wordBreak: 'break-word',
          }}
        >
          {downloadState.message}
        </div>
      ) : null}

      <div className="gxa-report-about" style={{ marginTop: 32, padding: '20px 24px', background: '#FBFAF7', borderRadius: 6, borderLeft: `3px solid ${primary}`, fontSize: 13, color: '#4A5A78', lineHeight: 1.8, wordBreak: 'break-word', overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>
        <strong style={{ color: '#0F2E5F' }}>关于本报告 · </strong>
        {scale?.disclaimer || '本结果仅供参考，不作为临床诊断依据。分数与解读根据本次真实作答计算。'}
      </div>
    </div>
  );
};

// ==================== 雷达图组件 ====================
function wrapRadarLabel(name, maxChars = 5) {
  const text = String(name || '').replace(/^维度[一二三四五六七八九十\d]+[：:]\s*/, '').trim() || '维度';
  const lines = [];
  for (let index = 0; index < text.length; index += maxChars) {
    lines.push(text.slice(index, index + maxChars));
  }
  return lines.slice(0, 2);
}

const RadarChart = ({ items, primary }) => {
  const size = 420;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 118;
  const count = items.length;
  const angles = items.map((_, index) => ((-90 + index * (360 / Math.max(count, 1))) * Math.PI) / 180);

  const points = items.map((item, i) => {
    const r = Math.max(0.08, clamp01(item.ratio)) * maxR;
    return [cx + r * Math.cos(angles[i]), cy + r * Math.sin(angles[i])];
  });
  const pointsStr = points.map(p => p.join(',')).join(' ');

  const axisEnd = angles.map(a => [cx + maxR * Math.cos(a), cy + maxR * Math.sin(a)]);
  const labelPos = angles.map(a => [cx + (maxR + 36) * Math.cos(a), cy + (maxR + 36) * Math.sin(a)]);

  return (
    <div className="gxa-report-radar-inner" style={{ display: 'flex', justifyContent: 'center', padding: '10px 0', width: '100%', maxWidth: '100%', overflow: 'hidden' }}>
      <svg viewBox={`0 0 ${size} ${size}`} style={{ width: '100%', maxWidth: size, height: 'auto', display: 'block' }}>
        {[100, 75, 50, 25].map(v => {
          const r = (v / 100) * maxR;
          const grid = angles.map(a => [cx + r * Math.cos(a), cy + r * Math.sin(a)]);
          return <polygon key={v} points={grid.map(p => p.join(',')).join(' ')} fill="none" stroke="#E8ECF3" strokeWidth="0.7"/>;
        })}
        {axisEnd.map((p, i) => (
          <line key={i} x1={cx} y1={cy} x2={p[0]} y2={p[1]} stroke="#E8ECF3" strokeWidth="0.7"/>
        ))}
        <polygon points={pointsStr} fill={primary} fillOpacity="0.22" stroke={primary} strokeWidth="2" strokeLinejoin="miter"/>
        {labelPos.map((p, i) => {
          const lines = wrapRadarLabel(items[i].label);
          return (
            <text key={i} x={p[0]} y={p[1] - ((lines.length - 1) * 7)} textAnchor="middle" fontSize="12" fontWeight="600" fill="#0F2E5F">
              {lines.map((line, lineIndex) => (
                <tspan key={`${line}-${lineIndex}`} x={p[0]} dy={lineIndex === 0 ? 0 : 14}>{line}</tspan>
              ))}
            </text>
          );
        })}
      </svg>
    </div>
  );
};

// ==================== 复用小组件 ====================
const StepIntro = ({ eyebrow, title, desc, meta, primary }) => (
  <div className="gxa-step-intro" style={{ textAlign: 'center', padding: '0 4px' }}>
    <div className="gxa-step-intro-eyebrow" style={{ fontSize: 12, color: primary, letterSpacing: 1, marginBottom: 12, fontWeight: 500, wordBreak: 'break-word' }}>{eyebrow.toUpperCase()}</div>
    <h1 className="gxa-step-intro-title" style={{ fontFamily: '"Noto Serif SC", serif', fontSize: 34, fontWeight: 700, margin: 0, color: '#0F2E5F', letterSpacing: 2, lineHeight: 1.3, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>{title}</h1>
    {desc ? (
      <p className="gxa-step-intro-desc" style={{ fontSize: 14, color: '#4A5A78', marginTop: 12, lineHeight: 1.8, wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}>{desc}</p>
    ) : null}
    {Array.isArray(meta) && meta.length > 0 ? (
      <div className="gxa-step-intro-meta" style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: '6px 14px', marginTop: desc ? 8 : 12, fontSize: 13, color: '#4A5A78', lineHeight: 1.6 }}>
        {meta.map((item, i) => (
          <React.Fragment key={`${item}-${i}`}>
            {i > 0 ? <span className="gxa-step-intro-meta-dot" aria-hidden="true">·</span> : null}
            <span>{item}</span>
          </React.Fragment>
        ))}
      </div>
    ) : null}
  </div>
);

const StepActions = ({ onBack, onNext, nextDisabled, primary, backLabel = '上一步', nextLabel = '下一步 →' }) => (
  <div className="gxa-step-actions" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 32, gap: 16 }}>
    <button onClick={onBack} style={{
      background: 'transparent', color: '#4A5A78', border: '1px solid #D0D6E0',
      padding: '14px 26px', borderRadius: 4, fontSize: 14, cursor: 'pointer',
      display: 'flex', alignItems: 'center', gap: 8,
    }}>← {backLabel}</button>
    <button onClick={onNext} disabled={nextDisabled} style={{
      background: nextDisabled ? '#D0D6E0' : primary, color: '#fff', border: 'none',
      padding: '14px 32px', borderRadius: 4, fontSize: 15, cursor: nextDisabled ? 'not-allowed' : 'pointer',
      fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8,
      boxShadow: nextDisabled ? 'none' : `0 8px 20px -8px ${primary}66`,
      transition: 'all .2s',
    }}>{nextLabel}</button>
  </div>
);

const FormGroupTitle = ({ children, primary, icon, style = {} }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, ...style }}>
    <div style={{ width: 32, height: 32, borderRadius: 6, background: `${primary}0C`, color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={16}/>
    </div>
    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>{children}</h4>
  </div>
);

const FormField = ({ label, required, children }) => (
  <div>
    <label style={{ display: 'block', fontSize: 13, color: '#4A5A78', marginBottom: 6, fontWeight: 500 }}>
      {label}{required && <span style={{ color: '#C8161D', marginLeft: 2 }}>*</span>}
    </label>
    {children}
  </div>
);

const fieldStyle = {
  width: '100%',
  padding: '11px 14px',
  border: '1px solid #E0E4EC',
  borderRadius: 4,
  fontSize: 14,
  fontFamily: 'inherit',
  outline: 'none',
  color: '#0F2E5F',
  background: '#fff',
  boxSizing: 'border-box',
};

const SegmentedControl = ({ options, value, onChange, primary }) => (
  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
    {options.map(opt => (
      <button key={opt} onClick={() => onChange(opt)} style={{
        background: value === opt ? primary : '#fff',
        color: value === opt ? '#fff' : '#4A5A78',
        border: value === opt ? `1px solid ${primary}` : '1px solid #E0E4EC',
        padding: '9px 14px', borderRadius: 4, fontSize: 13, cursor: 'pointer',
        fontWeight: value === opt ? 500 : 400,
        transition: 'all .15s',
      }}>{opt}</button>
    ))}
  </div>
);

const Select = ({ value, onChange, options }) => (
  <select value={value} onChange={e => onChange(e.target.value)} style={{ ...fieldStyle, appearance: 'none', backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%234A5A78\' stroke-width=\'2\'%3E%3Cpath d=\'M6 9l6 6 6-6\'/%3E%3C/svg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center', paddingRight: 36 }}>
    <option value="">请选择</option>
    {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
  </select>
);

export default OnboardingAssessment;
export { OnboardingAssessment };
