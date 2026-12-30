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
  DEFAULT_EMPLOYEE_INFO_PLACEHOLDERS,
  EMPTY_EMPLOYEE_INFO_FORM,
  areRequiredEmployeeInfoFieldsComplete,
  employeeInfoFieldOptions,
  hasExplicitEmployeeInfoConfigs,
  isEmployeeInfoComplete,
  isEmployeeInfoFieldAnalysis,
  missingRequiredEmployeeInfoFields,
  requiredEmployeeInfoFields,
  type EmployeeInfoFieldConfigMap,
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
import { ENTERPRISE_PROFILE_UPDATED_EVENT } from '@/components/auth/EnterpriseProfileDialog';
import { OnboardingReportView } from '@/components/onboarding/OnboardingReportView';
import { OpenInBrowserGuide } from '@/components/onboarding/OpenInBrowserGuide';
import {
  describeDynamicAnswerIssue,
  describeDynamicMissingReason,
  filterVisibleOnboardingAnswers,
  getOnboardingQuestionInputType,
  getVisibleOnboardingQuestions,
  isDynamicQuestionAnswered,
  isOnboardingMultipleQuestion,
  isOnboardingQuestionRequired,
  isUnboundedValueNumber,
  onboardingChoiceEntries,
  onboardingFollowUpValue,
  onboardingFollowUpsValue,
  optionHasMultiFollowUps,
  selectedOnboardingOptionId,
  serializeDynamicQuestionAnswer,
  setOnboardingMultipleFollowUp,
  setOnboardingMultipleFollowUpField,
  setOnboardingSingleFollowUpField,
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

function mergeResultEntry(baseItem, incomingItem) {
  if (!incomingItem || typeof incomingItem !== 'object') return baseItem;
  if (!baseItem || typeof baseItem !== 'object') return incomingItem;
  const baseTime = Date.parse(String(baseItem.completedAt || baseItem.submittedAt || ''));
  const incomingTime = Date.parse(String(incomingItem.completedAt || incomingItem.submittedAt || ''));
  if (Number.isFinite(baseTime) && Number.isFinite(incomingTime) && baseTime > incomingTime) {
    return baseItem;
  }
  if (baseItem.publicId && !incomingItem.publicId && !Number.isFinite(incomingTime)) {
    return baseItem;
  }
  return incomingItem;
}

function mergeResultsMap(baseMap, incomingMap) {
  const out = { ...(baseMap && typeof baseMap === 'object' ? baseMap : {}) };
  if (!incomingMap || typeof incomingMap !== 'object') return out;
  Object.entries(incomingMap).forEach(([scaleId, item]) => {
    if (!scaleId || !item || typeof item !== 'object') return;
    out[scaleId] = mergeResultEntry(out[scaleId], item);
  });
  return out;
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
  employeeInfoFieldConfigs,
  hideConsultation = false,
  hideLibrary = false,
  initialEmployeeInfo,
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
  employeeInfoFieldConfigs?: EmployeeInfoFieldConfigMap | null;
  hideConsultation?: boolean;
  hideLibrary?: boolean;
  initialEmployeeInfo?: { name?: string; empNo?: string };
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
  const basicComplete = isEmployeeInfoComplete(basicForm, employeeInfoFields, employeeInfoFieldConfigs);

  const activeScale = React.useMemo(
    () => activeScales.find((s) => s?.id === activeScaleId) || null,
    [activeScales, activeScaleId],
  );
  // 结果页兜底：若 activeScaleId 为空或指向已下线量表，回退到第一张有效量表，避免结果页空白
  const effectiveResultScale = React.useMemo(
    () => activeScale || activeScales[0] || null,
    [activeScale, activeScales],
  );
  const currentResult = (effectiveResultScale?.id ? resultsByScale[effectiveResultScale.id] : resultsByScale[activeScaleId]) || null;
  const activeScaleIdSet = React.useMemo(
    () => new Set(activeScales.map((s) => String(s?.id || '')).filter(Boolean)),
    [activeScales],
  );
  const completedIdsForUi = React.useMemo(() => {
    const ids = new Set((completedScaleIds || []).map(String));
    Object.entries(resultsByScale || {}).forEach(([id, value]) => {
      if (value && typeof value === 'object' && (value.publicId || value.submittedAt || value.result)) {
        ids.add(String(id));
      }
    });
    return Array.from(ids);
  }, [completedScaleIds, resultsByScale]);
  // 仅统计当前企业仍授权的量表完成数，避免历史已移除量表虚增完成数并误触发 allDone
  const completedActiveIds = React.useMemo(
    () => completedIdsForUi.filter((id) => activeScaleIdSet.has(String(id))),
    [activeScaleIdSet, completedIdsForUi],
  );
  const completedCount = completedActiveIds.length;
  const retakeMode = Boolean(activeScaleId) && retakeScaleId === activeScaleId;
  /** 选择页上每张量表的暂存情况：首次作答的进度，或已完成量表的重答进度（按当前题目定义计数） */
  const draftStatusByScale = React.useMemo(() => {
    const done = new Set(completedActiveIds.map(String));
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
  }, [activeScales, answersByScale, completedActiveIds, retakeDrafts]);
  const inProgressScaleIds = React.useMemo(
    () => Object.keys(draftStatusByScale).filter((id) => !draftStatusByScale[id].retake),
    [draftStatusByScale],
  );
  const allDone =
    activeScales.length > 0 &&
    activeScales.every((s) => s?.id && completedActiveIds.includes(String(s.id)));
  const completedResultScales = React.useMemo(
    () => activeScales.filter((s) => s?.id && completedActiveIds.includes(String(s.id))),
    [activeScales, completedActiveIds],
  );
  const viewableResultScales = React.useMemo(() => {
    if (allDone) return activeScales;
    if (completedResultScales.length > 0) return completedResultScales;
    return effectiveResultScale ? [effectiveResultScale] : activeScales;
  }, [activeScales, allDone, completedResultScales, effectiveResultScale]);
  const resultPageIndex = React.useMemo(() => {
    const targetId = effectiveResultScale?.id || activeScaleId;
    const idx = viewableResultScales.findIndex((s) => s?.id === targetId);
    return idx >= 0 ? idx : 0;
  }, [activeScaleId, effectiveResultScale, viewableResultScales]);
  const resultPageTotal = viewableResultScales.length;
  /** 提交当前量表后，是否还有未完成的量表（用于按钮文案与跳转） */
  const hasMoreScalesAfterSubmit = React.useMemo(() => {
    if (!activeScaleId || activeScales.length <= 1) return false;
    const doneAfter = new Set(completedActiveIds);
    doneAfter.add(String(activeScaleId));
    return activeScales.some((s) => s?.id && !doneAfter.has(String(s.id)));
  }, [activeScaleId, activeScales, completedActiveIds]);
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
        isEmployeeInfoComplete(basicInfo || snap.basicInfo, employeeInfoFields, employeeInfoFieldConfigs)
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
    const submittedReportMap = {};
    if (Array.isArray(snap.submittedReports)) {
      snap.submittedReports.forEach((item) => {
        const id = String(item?.assessmentId || '');
        if (!id) return;
        submittedReportMap[id] = item;
      });
    }
    const mergedIncomingResults = mergeResultsMap(
      submittedReportMap,
      snap.resultsByScale && typeof snap.resultsByScale === 'object' ? snap.resultsByScale : {},
    );
    if (Object.keys(mergedIncomingResults).length > 0) {
      setResultsByScale((current) => mergeResultsMap(current, mergedIncomingResults));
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
  }, [employeeInfoFieldConfigs, employeeInfoFields, normalizeRestorableStep]);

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
      resultsByScale: mergeResultsMap(remoteResults, localResults),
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
        const prefillBasic = {
          ...EMPTY_BASIC_FORM,
          ...(initialEmployeeInfo?.empNo ? { empNo: String(initialEmployeeInfo.empNo).trim() } : {}),
          ...(initialEmployeeInfo?.name ? { name: String(initialEmployeeInfo.name).trim() } : {}),
        };
        let localBasic = prefillBasic;
        const savedBasic = localStorage.getItem(basicKey);
        if (savedBasic) {
          const parsed = JSON.parse(savedBasic);
          if (parsed && typeof parsed === 'object') {
            const nonEmptyParsed = Object.fromEntries(
              Object.entries(parsed).filter(([, v]) => v != null && String(v).trim() !== ''),
            );
            localBasic = { ...prefillBasic, ...nonEmptyParsed };
          }
        }
        setBasicForm(localBasic);
        let restored = normalizeRestorableStep(localStorage.getItem(progressKey));
        if (
          isEmployeeInfoComplete(localBasic, employeeInfoFields, employeeInfoFieldConfigs)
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
              || isEmployeeInfoComplete(remote.basicInfo, employeeInfoFields, employeeInfoFieldConfigs)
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
    employeeInfoFieldConfigs,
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

  // 顶部登录栏「管理个人信息」保存后实时同步到本页，避免后续提交进度触发 409 冲突
  React.useEffect(() => {
    if (!slug) return undefined;
    const targetSlug = String(slug).trim().toLowerCase();
    const onProfileUpdated = (event) => {
      const detail = event?.detail;
      if (!detail || detail.slug !== targetSlug || !detail.progress) return;
      suppressServerSyncRef.current = true;
      const snap = detail.progress;
      if (snap.basicInfo && typeof snap.basicInfo === 'object') {
        setBasicForm((prev) => ({ ...prev, ...snap.basicInfo }));
      }
      if (snap.updatedAt) {
        serverUpdatedAtRef.current = snap.updatedAt;
      }
      lastRemoteRef.current = snap;
      queueMicrotask(() => { suppressServerSyncRef.current = false; });
    };
    window.addEventListener(ENTERPRISE_PROFILE_UPDATED_EVENT, onProfileUpdated);
    return () => window.removeEventListener(ENTERPRISE_PROFILE_UPDATED_EVENT, onProfileUpdated);
  }, [slug]);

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
    if (!viewableResultScales.length) return;
    const currentIdx = viewableResultScales.findIndex((s) => s?.id === activeScaleId);
    const base = currentIdx >= 0 ? currentIdx : 0;
    const nextIdx = direction === 'prev' ? base - 1 : base + 1;
    if (nextIdx < 0 || nextIdx >= viewableResultScales.length) return;
    const next = viewableResultScales[nextIdx];
    if (!next?.id) return;
    setActiveScaleId(next.id);
    setSubmitError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeScaleId, viewableResultScales]);

  const buildAnswersForScale = React.useCallback((scale) => {
    // 重新作答时提交重答草稿里的答案，而不是上一次的答案
    const raw = (retakeScaleId && retakeScaleId === scale.id
      ? retakeDrafts[scale.id]?.answers
      : answersByScale[scale.id]) || {};
    const items = Array.isArray(scale?.items) ? scale.items : [];
    const answers = {};
    if (scale?.scale === 'dynamic') {
      // 按题目显隐规则过滤：隐藏题的残留作答不提交，与后端 validate_submission_answers 保持一致
      const visibleRaw = filterVisibleOnboardingAnswers(items, raw);
      const visibleItems = getVisibleOnboardingQuestions(items, visibleRaw);
      visibleItems.forEach((item, index) => {
        const questionId = item?.id || String(index);
        const value = visibleRaw[questionId];
        if (item && typeof item === 'object') {
          const serialized = serializeDynamicQuestionAnswer(item, value);
          if (serialized !== undefined) {
            answers[questionId] = serialized;
          }
        }
      });
      return answers;
    }
    items.forEach((item, index) => {
      const questionId = item?.id || String(index);
      const value = raw[questionId] ?? raw[index];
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
      const raw = (isRetake
        ? retakeDrafts[scale.id]?.answers
        : answersByScale[scale.id]) || {};
      const visibleRaw = filterVisibleOnboardingAnswers(scale.items || [], raw);
      const visibleItems = getVisibleOnboardingQuestions(scale.items || [], visibleRaw);
      const invalidVisible = visibleItems.find((item, index) => {
        if (!item) return false;
        const questionId = item.id || String(index);
        if (isOnboardingQuestionRequired(item)) {
          return answers[questionId] === undefined;
        }
        return describeDynamicAnswerIssue(item, visibleRaw[questionId]) !== '';
      });
      if (invalidVisible) {
        const issue = describeDynamicAnswerIssue(invalidVisible, visibleRaw[invalidVisible.id]);
        setSubmitError(
          issue
            ? `请检查题目「${invalidVisible.text || invalidVisible.id}」：${issue}`
            : `请先完成题目：${invalidVisible.text || invalidVisible.id}`,
        );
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
        // 优先保留企业链接定制的量表展示名（assessmentTitles），回退后端返回名
        assessmentTitle: scale.name || saved?.assessmentTitle,
        assessmentSubtitle: scale.subtitle || saved?.assessmentSubtitle,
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
    const scalesForPdf = (allDone ? activeScales : (effectiveResultScale ? [effectiveResultScale] : []))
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
            // 企业链接定制量表名（scale.name）优先于后端报告原名
            title: scale.name || report.assessmentTitle || '测评量表',
            subtitle: scale.subtitle || '',
            publicId: report.publicId,
            reportIntro: scale.reportIntro || '',
            completedAt: report.completedAt || report.submittedAt || '',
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
  }, [activeScales, allDone, apiBaseUrl, companyName, downloadState.busy, effectiveResultScale, resultsByScale, siteName, slug]);

  const showStepper = step === 'basic' || step === 'select' || step === 'scale' || step === 'scaleResult';

  return (
    <div className="gxa-onb-root" style={{
      minHeight: '100vh',
      overflowX: 'clip',
      background: `linear-gradient(180deg, ${warm} 0%, #FBF7F0 40%, #fff 100%)`,
      color: '#1A2846',
      fontFamily: '"Noto Sans SC", "PingFang SC", system-ui, sans-serif',
    }}>
      <div
        className="zj-sticky-header zj-onb-sticky-stack"
        style={{
          position: 'sticky',
          top: 'var(--zj-session-bar-offset, 0px)',
          zIndex: 50,
          background: '#fff',
          boxShadow: '0 4px 14px -8px rgba(15, 46, 95, 0.08)',
        }}
      >
        <OnbHeader primary={primary} primaryDark={primaryDark} step={step} companyName={companyName} siteName={siteName} logoUrl={logoUrl} homeHref={homeHref}/>
        {showStepper && <OnbStepper primary={primary} step={step}/>}
      </div>

      {syncNotice ? (
        <div
          role="status"
          className="gxa-onb-notice"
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
            hideConsultation={hideConsultation}
            onNext={() => goto(basicComplete ? 'select' : 'basic')}
          />
        )}
        {step === 'basic' && (
          <StepBasic
            primary={primary}
            primaryDark={primaryDark}
            visibleFields={employeeInfoFields}
            customFields={customEmployeeInfoFields}
            fieldConfigs={employeeInfoFieldConfigs}
            form={basicForm}
            setForm={setBasicFormFromUser}
            alreadyConsented={basicComplete}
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
            completedScaleIds={completedActiveIds}
            allDone={allDone}
            inProgressScaleIds={inProgressScaleIds}
            draftStatus={draftStatusByScale}
            primary={primary}
            primaryDark={primaryDark}
            homeHref={homeHref}
            onBack={() => goto('basic')}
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
          <OnboardingReportView
            report={currentResult}
            scale={effectiveResultScale}
            scales={viewableResultScales}
            resultsByScale={resultsByScale}
            completedCount={completedCount}
            totalEnterpriseScales={activeScales.length}
            primary={primary}
            primaryDark={primaryDark}
            accent={accent}
            warm={warm}
            companyName={companyName}
            siteName={siteName}
            slug={slug}
            homeHref={homeHref}
            hideConsultation={hideConsultation}
            hideLibrary={hideLibrary}
            submitError={submitError}
            resultPageIndex={resultPageIndex}
            resultPageTotal={resultPageTotal}
            onSelectScale={resultPageTotal > 1 ? (id) => {
              setActiveScaleId(id);
              setSubmitError('');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            } : undefined}
            onPrevResult={resultPageTotal > 1 ? () => goToResultPage('prev') : undefined}
            onNextResult={resultPageTotal > 1 ? () => goToResultPage('next') : undefined}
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

// ==================== 顶部导航 ====================
const FALLBACK_LOCAL_LOGO = '/assets/eap-default-logo.png';

function normalizeHeaderLogo(raw) {
  const value = String(raw || '').trim();
  if (!value) return FALLBACK_LOCAL_LOGO;
  if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(value)) {
    return value.replace(/^https?:\/\/[^/]+/i, '') || FALLBACK_LOCAL_LOGO;
  }
  return value;
}

const OnbHeader = ({ primary, primaryDark, step, companyName, siteName, logoUrl, homeHref }) => {
  const resolvedLogo = normalizeHeaderLogo(logoUrl);
  const [logoSrc, setLogoSrc] = React.useState(resolvedLogo);
  React.useEffect(() => {
    setLogoSrc(resolvedLogo);
  }, [resolvedLogo]);
  return (
    <header style={{ background: '#fff', borderBottom: '1px solid #E8ECF3' }}>
      <div className="gxa-onb-header-inner" style={{ maxWidth: 1360, margin: '0 auto', padding: '16px 40px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <a href={homeHref} className="gxa-onb-brand-link" style={{ display: 'flex', alignItems: 'center', gap: 14, textDecoration: 'none', color: 'inherit', minWidth: 0, flex: 1 }}>
          <img
            src={logoSrc}
            alt=""
            onError={() => {
              if (logoSrc !== FALLBACK_LOCAL_LOGO) setLogoSrc(FALLBACK_LOCAL_LOGO);
            }}
            className="gxa-onb-brand-logo"
            style={{ height: 44, width: 44, borderRadius: 6, flexShrink: 0, objectFit: 'cover' }}
          />
          <div style={{ minWidth: 0 }}>
            <div className="gxa-onb-brand-title" style={{ fontSize: 18, fontWeight: 700, letterSpacing: 2, color: primary, fontFamily: '"Noto Serif SC", serif', whiteSpace: 'nowrap' }}>{siteName}</div>
            <div className="gxa-onb-brand-sub" style={{ fontSize: 11, color: '#4A5A78', letterSpacing: 1, marginTop: 2 }}>{companyName ? `${companyName} · 员工心理测评` : '员工心理测评'}</div>
          </div>
        </a>
        <div className="gxa-onb-header-actions" style={{ display: 'flex', alignItems: 'center', gap: 24, flexShrink: 0 }}>
          <div className="gxa-onb-header-meta" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#4A5A78' }}>
            <Icon name="lock" size={14} color={primary}/>
            <span>结果严格保密</span>
          </div>
          <a href={homeHref} className="gxa-onb-header-exit" style={{ fontSize: 13, color: '#4A5A78', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
            退出
          </a>
        </div>
      </div>
    </header>
  );
};

// ==================== 步骤条 ====================
const STEP_ORDER = ['basic', 'select', 'scale', 'scaleResult'];
const STEP_LABELS = ['基础信息', '量表选择', '量表作答', '结果查看'];

const OnbStepper = ({ primary, step }) => {
  const currentIdx = STEP_ORDER.indexOf(step);
  return (
    <div style={{ background: '#fff', borderBottom: '1px solid #E8ECF3' }}>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '14px 40px', display: 'flex', alignItems: 'center', gap: 0 }} className="gxa-onb-stepper">
        {STEP_LABELS.map((label, i) => (
          <React.Fragment key={label}>
            <div className="gxa-onb-stepper-item" style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <div className="gxa-onb-stepper-dot" style={{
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
              <div className="gxa-onb-stepper-line" style={{ flex: 1, height: 1, background: i < currentIdx ? primary : '#E8ECF3', margin: '0 16px', transition: 'background .3s' }}/>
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
const StepWelcome = ({ assessmentCount, primary, primaryDark, accent, companyName, slogan, hideConsultation = false, onNext }) => (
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
        {hideConsultation
          ? '完成后你将获得：一份可视化的个人心理画像，以及针对性的成长与调节建议。'
          : '完成后你将获得：一份可视化的心理画像、个性化的成长建议，以及可按需预约的 EAP 咨询资源。'}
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
const DEFAULT_VISIBLE_FIELDS = [
  'empNo', 'name', 'gender', 'age', 'edu', 'joinDate',
  'dept', 'post', 'category', 'workLoc',
  'livingStatus', 'hasFamily',
];

const LEGACY_FIELD_OPTIONS = {
  gender: ['男', '女'],
  age: ['≤22', '23-28', '29-35', '36-45', '46+'],
  edu: ['大专', '本科', '硕士', '博士', '其他'],
  category: ['一线业务', '项目管理', '职能支持', '技术研发'],
  workLoc: ['办公现场', '公司本部', '远程办公'],
  livingStatus: ['与家人同住', '独居', '单位宿舍', '合租'],
  hasFamily: ['同城', '异地', '暂无家人'],
};

const StepBasic = ({
  primary,
  primaryDark,
  onNext,
  onBack,
  visibleFields,
  customFields,
  fieldConfigs,
  form,
  setForm,
  alreadyConsented = false,
}) => {
  const [consentChecked, setConsentChecked] = React.useState(() => Boolean(alreadyConsented));
  React.useEffect(() => {
    if (alreadyConsented) setConsentChecked(true);
  }, [alreadyConsented]);
  const [consentOpen, setConsentOpen] = React.useState(false);
  const [showMissing, setShowMissing] = React.useState(false);
  const [blockedHint, setBlockedHint] = React.useState('');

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

  const set = (k, v) => {
    setForm((f) => ({ ...f, [k]: v }));
    setBlockedHint('');
  };

  const explicitConfigs = hasExplicitEmployeeInfoConfigs(fieldConfigs);
  const required = requiredEmployeeInfoFields(visibleFields, fieldConfigs);
  const missingFields = missingRequiredEmployeeInfoFields(form, visibleFields, customList, fieldConfigs);
  const missingIdSet = new Set(missingFields.map((item) => item.id));
  const isValid = areRequiredEmployeeInfoFieldsComplete(form, visibleFields, fieldConfigs);
  const canProceed = isValid && consentChecked;

  React.useEffect(() => {
    if (canProceed) {
      setShowMissing(false);
      setBlockedHint('');
    }
  }, [canProceed]);

  const handleBlockedNext = () => {
    setShowMissing(true);
    if (missingFields.length > 0) {
      const names = missingFields.slice(0, 4).map((item) => item.label).join('、');
      const suffix = missingFields.length > 4 ? `等 ${missingFields.length} 项` : '';
      setBlockedHint(`请先完成必填项：${names}${suffix}${!consentChecked ? '，并勾选同意《知情同意书》' : ''}`);
      return;
    }
    if (!consentChecked) {
      setBlockedHint('请先勾选同意《知情同意书》后再进入量表作答');
    }
  };

  const renderControl = (fieldId, label) => {
    const rawValue = form[fieldId] == null ? '' : String(form[fieldId]);
    if (explicitConfigs) {
      if (isEmployeeInfoFieldAnalysis(fieldId, fieldConfigs)) {
        const options = employeeInfoFieldOptions(fieldId, fieldConfigs);
        const selectValue = options.includes(rawValue) ? rawValue : '';
        return <Select value={selectValue} onChange={(v) => set(fieldId, v)} options={options} />;
      }
      if (fieldId === 'joinDate') {
        return <input type="date" value={rawValue} onChange={(e) => set(fieldId, e.target.value)} style={fieldStyle} />;
      }
      return (
        <input
          type="text"
          placeholder={DEFAULT_EMPLOYEE_INFO_PLACEHOLDERS[fieldId] || `请输入${label}`}
          value={rawValue}
          onChange={(e) => set(fieldId, e.target.value)}
          style={fieldStyle}
        />
      );
    }
    // 兼容历史尚未保存新版逐字段配置的企业链接
    if (fieldId === 'edu') {
      return <Select value={rawValue} onChange={(v) => set(fieldId, v)} options={LEGACY_FIELD_OPTIONS.edu} />;
    }
    if (fieldId === 'joinDate') {
      return <input type="date" value={rawValue} onChange={(e) => set(fieldId, e.target.value)} style={fieldStyle} />;
    }
    if (fieldId in LEGACY_FIELD_OPTIONS) {
      return <SegmentedControl options={LEGACY_FIELD_OPTIONS[fieldId]} value={rawValue} onChange={(v) => set(fieldId, v)} primary={primary} />;
    }
    return (
      <input
        type="text"
        placeholder={DEFAULT_EMPLOYEE_INFO_PLACEHOLDERS[fieldId] || `请输入${label}`}
        value={rawValue}
        onChange={(e) => set(fieldId, e.target.value)}
        style={fieldStyle}
      />
    );
  };

  const renderField = (fieldId, label) => (
    <FormField
      key={fieldId}
      label={label}
      required={required.includes(fieldId)}
      missing={showMissing && missingIdSet.has(fieldId)}
    >
      {renderControl(fieldId, label)}
    </FormField>
  );

  const lifeHasRequired = required.includes('livingStatus') || required.includes('hasFamily');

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
              {show('empNo') && renderField('empNo', '工号')}
              {show('name') && renderField('name', '姓名')}
              {show('gender') && renderField('gender', '性别')}
              {show('age') && renderField('age', '年龄')}
              {show('edu') && renderField('edu', '学历')}
              {show('joinDate') && renderField('joinDate', '入职日期')}
            </div>
          </>
        )}

        {showJob && (
          <>
            <FormGroupTitle primary={primary} icon="building" style={{ marginTop: showPersonal ? 32 : 0 }}>岗位信息</FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {show('dept') && renderField('dept', '所属部门')}
              {show('post') && renderField('post', '岗位')}
              {show('category') && renderField('category', '岗位类别')}
              {show('workLoc') && renderField('workLoc', '工作地')}
            </div>
          </>
        )}

        {showLife && (
          <>
            <FormGroupTitle primary={primary} icon="heart" style={{ marginTop: (showPersonal || showJob) ? 32 : 0 }}>
              生活情况{' '}
              <span style={{ fontSize: 11, color: '#8B96A8', fontWeight: 400, marginLeft: 8 }}>
                {lifeHasRequired ? '用于识别支持系统' : '选填 · 用于识别支持系统'}
              </span>
            </FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {show('livingStatus') && renderField('livingStatus', '居住状况')}
              {show('hasFamily') && renderField('hasFamily', '是否与家人异地')}
            </div>
          </>
        )}

        {shownCustom.length > 0 && (
          <>
            <FormGroupTitle primary={primary} icon="edit" style={{ marginTop: (showPersonal || showJob || showLife) ? 32 : 0 }}>
              自定义字段
            </FormGroupTitle>
            <div className="gxa-form-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              {shownCustom.map((field) => renderField(field.id, field.label))}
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
              border: consentChecked ? `1.5px solid ${primary}40` : (showMissing && !consentChecked ? '1.5px solid #EFA8A2' : '1.5px solid transparent'),
              transition: 'all .2s',
            }}
          >
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => {
                setConsentChecked(e.target.checked);
                setBlockedHint('');
              }}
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

      <StepActions
        onBack={onBack}
        onNext={onNext}
        onBlockedNext={handleBlockedNext}
        nextDisabled={!canProceed}
        primary={primary}
        nextLabel="进入量表作答 →"
      />

      {blockedHint ? (
        <div role="alert" style={{ textAlign: 'center', marginTop: 12, fontSize: 13, color: '#B42318', fontWeight: 500 }}>
          {blockedHint}
        </div>
      ) : !canProceed ? (
        <div style={{ textAlign: 'center', marginTop: 12, fontSize: 12, color: '#8B96A8' }}>
          {!isValid && required.length > 0 ? '请完成所有带 * 的必填项' : null}
          {!isValid && required.length > 0 && !consentChecked ? '，并' : null}
          {!consentChecked ? '勾选同意《知情同意书》后继续' : null}
        </div>
      ) : null}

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
          ? '以下为本企业授权的测评量表，完成后即可查看结果；连续作答时点「继续作答」将自动进入下一张。'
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
          全部量表已完成。你可以查看各量表结果，或
          <a href={homeHref} style={{ color: primary, marginLeft: 4, fontWeight: 600 }}>返回首页</a>。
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
                <div className="gxa-scale-select-heading" style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
                  <div
                    className="gxa-scale-select-index"
                    style={{
                      width: 28, height: 28, borderRadius: '50%',
                      background: done ? primary : `${primary}12`,
                      color: done ? '#fff' : primary,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: 13, fontWeight: 700, flexShrink: 0, marginTop: 1,
                    }}
                  >
                    {done ? <Icon name="check" size={14}/> : index + 1}
                  </div>
                  <div
                    className="gxa-scale-select-title-row"
                    style={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 28,
                      display: 'flex',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '6px 10px',
                    }}
                  >
                    <h3
                      className="gxa-scale-select-name"
                      style={{
                        margin: 0, fontSize: 18, fontWeight: 700, color: '#0F2E5F',
                        fontFamily: '"Noto Serif SC", serif', letterSpacing: 0.5,
                        lineHeight: 1.45, maxWidth: '100%', minWidth: 0,
                        wordBreak: 'break-word', overflowWrap: 'anywhere',
                      }}
                    >
                      {scale.name}
                    </h3>
                    {done || inProgress ? (
                      <span
                        className="gxa-scale-select-badge"
                        style={{
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 11, fontWeight: 600, color: primary,
                          background: `${primary}12`, padding: '3px 9px', borderRadius: 999,
                          lineHeight: 1.4, flexShrink: 0, whiteSpace: 'nowrap',
                        }}
                      >
                        {done ? '已完成' : '作答中'}
                      </span>
                    ) : null}
                    {retaking ? (
                      <span
                        className="gxa-scale-select-badge"
                        style={{
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 11, fontWeight: 600, color: '#8F6510',
                          background: '#E0A5281C', padding: '3px 9px', borderRadius: 999,
                          lineHeight: 1.4, flexShrink: 0, whiteSpace: 'nowrap',
                        }}
                      >
                        重新作答中
                      </span>
                    ) : null}
                  </div>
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
                {done ? (
                  <button
                    type="button"
                    onClick={() => onViewResult(scale.id)}
                    style={{
                      background: '#fff', color: primary, border: `1.5px solid ${primary}`,
                      padding: '11px 18px', borderRadius: 4, fontSize: 14, fontWeight: 600, cursor: 'pointer',
                      whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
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
                    whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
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

/** 选项追问的填写框：支持单项追问（单列）与多项追问网格内的紧凑子项 */
const ScaleFollowUpField = ({ followUp, optionLabel = '', value, onChange, compact = false }) => {
  const validation = followUp?.validation || {};
  const unboundedInteger = followUp?.inputType === 'number'
    && isUnboundedValueNumber(validation, followUp?.scoreMode);
  const numberPlaceholder = validation.min != null && validation.max != null
    ? `${validation.min}–${validation.max}`
    : unboundedInteger
      ? (validation.min != null && Number(validation.min) > 0
        ? `不小于 ${validation.min} 的整数`
        : '请填写 0 或正整数')
      : validation.min != null
        ? `不小于 ${validation.min}`
        : validation.max != null
          ? `不大于 ${validation.max}`
          : '请填写数字';
  const inputStyle = {
    width: '100%', boxSizing: 'border-box', height: 38, padding: '0 12px',
    background: '#fff', border: '1.5px solid #E8ECF3', borderRadius: 4,
    fontSize: 13, color: '#1A2846', fontFamily: 'inherit', outline: 'none',
  };
  return (
    <div
      className={compact ? 'gxa-scale-followup-item' : 'gxa-scale-followup'}
      style={compact ? {
        padding: '10px 12px',
        background: '#FBFAF7',
        border: '1px solid #E8ECF3',
        borderRadius: 4,
        minWidth: 0,
      } : {
        marginTop: 12,
        marginLeft: 38,
        padding: '12px 14px',
        background: '#fff',
        border: '1px dashed #D0D6E0',
        borderRadius: 4,
      }}
    >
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
          inputMode={unboundedInteger ? 'numeric' : 'decimal'}
          step={unboundedInteger ? 1 : 'any'}
          aria-label={followUp.label || '请补充填写'}
          min={validation.min ?? (unboundedInteger ? 0 : undefined)}
          max={validation.max}
          placeholder={numberPlaceholder}
          value={typeof value === 'number' && Number.isFinite(value) ? value : ''}
          onChange={(event) => {
            const raw = event.target.value;
            const parsed = Number(raw);
            onChange(raw === '' || !Number.isFinite(parsed) ? undefined : parsed);
          }}
          style={compact ? inputStyle : { ...inputStyle, maxWidth: 260 }}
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

/** 单选项多项追问容器：选中选项后展示全部追问字段（桌面并排、移动端单列） */
const ScaleMultiFollowUpFields = ({ fields, optionLabel = '', values, onFieldChange }) => {
  const columns = Math.max(1, Math.min(Array.isArray(fields) ? fields.length : 1, 3));
  return (
    <div
      className="gxa-scale-followup gxa-scale-followup-multi"
      style={{
        marginTop: 12,
        marginLeft: 38,
        padding: '12px 14px',
        background: '#fff',
        border: '1px dashed #D0D6E0',
        borderRadius: 4,
      }}
    >
      {optionLabel ? (
        <div style={{ marginBottom: 10, fontSize: 12, color: '#0F2E5F', fontWeight: 600, lineHeight: 1.5, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
          「{optionLabel}」补充填写
        </div>
      ) : null}
      <div
        className="gxa-scale-multi-followup-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
          gap: 10,
        }}
      >
        {(fields || []).map((field) => (
          <ScaleFollowUpField
            key={field.id}
            followUp={field}
            value={values?.[field.id]}
            onChange={(value) => onFieldChange(field.id, value)}
            compact
          />
        ))}
      </div>
    </div>
  );
};

/** 计算顶部固定导航 + 登录条占用的高度，供自动下滑和漏题定位避让吸顶栏 */
function getOnboardingStickyOffset() {
  if (typeof document === 'undefined') return 140;
  const stickyNodes = document.querySelectorAll('.zj-session-bar, .zj-sticky-header');
  let total = 0;
  stickyNodes.forEach((node) => {
    const rect = node.getBoundingClientRect();
    if (rect.height > 0) total += rect.height;
  });
  return Math.max(88, Math.ceil(total) + 14);
}

/** 选项不多时按钮排开，便于手机上点选；更多选项用下拉框（与 EAP 端一致） */
const MAX_INLINE_DEMOGRAPHIC_OPTIONS = 6;

/** 量表的人口学题（单选 / 多选 / 填空 / 数字 / 日期）；已填写但不合规时给出提示 */
const ScaleDemographicField = ({ question, index, value, primary, missing = false, focused = false, onAdvance, onChange }) => {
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
                  const nextValue = selected && !question.required ? undefined : option.value;
                  onChange(nextValue);
                  if (nextValue !== undefined) onAdvance?.();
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
    <div
      data-onb-demographic={index}
      className="gxa-scale-question"
      style={{
        padding: '18px 16px 20px',
        background: missing ? '#FFF8F7' : '#FBFAF7',
        border: missing ? `1.5px solid ${focused ? '#D1433F' : '#F0B6B1'}` : '1.5px solid transparent',
        borderRadius: 6,
        scrollMarginTop: 'calc(var(--zj-session-bar-offset, 0px) + 156px)',
        transition: 'background .2s, border-color .2s',
      }}
    >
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
          {missing ? (
            <span style={{ display: 'inline-block', marginLeft: 8, padding: '1px 8px', borderRadius: 999, background: '#FDE8E6', color: '#B42318', fontSize: 11.5, fontWeight: 600, lineHeight: '18px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
              {issue ? '请检查' : '未填写'}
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
      const stickyHeaders = document.querySelectorAll('.zj-session-bar, .zj-sticky-header');
      let stickyHeight = 0;
      stickyHeaders.forEach((node) => {
        stickyHeight += node.getBoundingClientRect().height;
      });
      const minClearance = Math.max(120, Math.ceil(stickyHeight) + 16);
      window.scrollTo(0, Math.max(0, window.scrollY + rect.top - Math.max(minClearance, (window.innerHeight - rect.height) / 2)));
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
  const rawItems = React.useMemo(
    () => (Array.isArray(scale?.items) ? scale.items : []),
    [scale?.items],
  );
  const hasConditionalQuestions = React.useMemo(
    () => scale?.scale === 'dynamic' && rawItems.some((item) => Boolean(item?.visibleWhen)),
    [rawItems, scale?.scale],
  );
  const visibleItems = React.useMemo(
    () => (scale?.scale === 'dynamic' ? getVisibleOnboardingQuestions(rawItems, answers) : rawItems),
    [answers, rawItems, scale?.scale],
  );
  const answerKey = (item, i) => (scale?.scale === 'dynamic' && item?.id != null ? item.id : i);
  const isItemAnswered = (item, i) => {
    const key = answerKey(item, i);
    const val = answers[key];
    if (scale?.scale === 'dynamic' && item && typeof item === 'object') {
      return isDynamicQuestionAnswered(item, val);
    }
    return val != null && val !== '';
  };
  const answered = visibleItems.filter(isItemAnswered).length;
  const demoTotal = hasConditionalQuestions
    ? Math.max(visibleItems.length, 1)
    : Math.max(Number(scale?.demoTotal) || rawItems.length || 0, 1);
  const isComplete = scale?.scale === 'dynamic'
    ? visibleItems.length > 0 && visibleItems.every((item, i) => {
      const val = answers[answerKey(item, i)];
      if (isOnboardingQuestionRequired(item)) {
        return isDynamicQuestionAnswered(item, val);
      }
      return describeDynamicAnswerIssue(item, val) === '';
    })
    : answered >= demoTotal;
  const setAns = (item, i, v) => setScaleAnswer(scaleId, answerKey(item, i), v);

  const missingQuestions = React.useMemo(() => {
    const list = [];
    visibleItems.forEach((item, i) => {
      const key = scale?.scale === 'dynamic' && item?.id != null ? item.id : i;
      const val = answers[key];
      if (scale?.scale === 'dynamic' && item && typeof item === 'object') {
        const required = isOnboardingQuestionRequired(item);
        const ok = isDynamicQuestionAnswered(item, val);
        if (required && !ok) {
          list.push({
            index: i,
            number: i + 1,
            reason: describeDynamicMissingReason(item, val),
          });
        } else if (!required && !ok) {
          const issue = describeDynamicAnswerIssue(item, val);
          if (issue) {
            list.push({ index: i, number: i + 1, reason: issue });
          }
        }
        return;
      }
      if (val != null && val !== '') return;
      list.push({ index: i, number: i + 1, reason: '未作答' });
    });
    return list;
  }, [answers, scale?.scale, visibleItems]);

  const missingQuestionMap = React.useMemo(() => {
    const map = {};
    missingQuestions.forEach((entry) => { map[entry.index] = entry; });
    return map;
  }, [missingQuestions]);

  const missingDemographics = React.useMemo(() => {
    const list = [];
    demographicQuestions.forEach((question, idx) => {
      const val = demographicValues[question.id];
      const empty = isDemographicValueEmpty(val);
      const issue = empty ? '' : demographicValueIssue(question, val);
      if ((question.required && empty) || issue) {
        list.push({ index: idx, id: question.id, text: question.text, reason: issue || '未填写' });
      }
    });
    return list;
  }, [demographicQuestions, demographicValues]);

  const missingDemographicMap = React.useMemo(() => {
    const map = {};
    missingDemographics.forEach((entry) => { map[entry.id] = entry; });
    return map;
  }, [missingDemographics]);

  const [showMissingMarks, setShowMissingMarks] = React.useState(false);
  const [showMissingDemographics, setShowMissingDemographics] = React.useState(false);
  const [focusedMissingIndex, setFocusedMissingIndex] = React.useState(null);
  const [focusedMissingDemoIndex, setFocusedMissingDemoIndex] = React.useState(null);
  const [blockedNotice, setBlockedNotice] = React.useState('');
  const [toastTop, setToastTop] = React.useState(120);

  const autoScrollTimerRef = React.useRef(null);
  const cancelAutoScroll = React.useCallback(() => {
    if (autoScrollTimerRef.current != null) {
      window.clearTimeout(autoScrollTimerRef.current);
      autoScrollTimerRef.current = null;
    }
  }, []);
  React.useEffect(() => () => cancelAutoScroll(), [cancelAutoScroll]);

  const scrollToElementWithOffset = React.useCallback((el, { onlyDown = false } = {}) => {
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const stickyOffset = getOnboardingStickyOffset();
    const targetTop = Math.max(0, window.scrollY + rect.top - stickyOffset);
    if (onlyDown && targetTop <= window.scrollY + 6) return;
    const reducedMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({
      top: targetTop,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, []);

  const revealActionsIfBelowFold = React.useCallback(() => {
    if (typeof window === 'undefined') return;
    const actionsEl = document.querySelector('[data-onb-step-actions="true"]');
    if (!actionsEl) return;
    const rect = actionsEl.getBoundingClientRect();
    if (rect.bottom > window.innerHeight - 16) {
      const targetTop = Math.max(0, window.scrollY + (rect.bottom - window.innerHeight) + 24);
      const reducedMotion = typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({
        top: targetTop,
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    }
  }, []);

  const scheduleAutoScrollToQuestion = React.useCallback((currentVisibleIndex) => {
    if (typeof window === 'undefined') return;
    cancelAutoScroll();
    autoScrollTimerRef.current = window.setTimeout(() => {
      autoScrollTimerRef.current = null;
      const nextEl = document.querySelector(`[data-onb-question="${currentVisibleIndex + 1}"]`);
      if (nextEl) {
        scrollToElementWithOffset(nextEl, { onlyDown: true });
        return;
      }
      revealActionsIfBelowFold();
    }, 160);
  }, [cancelAutoScroll, revealActionsIfBelowFold, scrollToElementWithOffset]);

  const scheduleAutoScrollToDemographic = React.useCallback((currentIndex) => {
    if (typeof window === 'undefined') return;
    cancelAutoScroll();
    const totalDemo = demographicQuestions.length;
    autoScrollTimerRef.current = window.setTimeout(() => {
      autoScrollTimerRef.current = null;
      if (currentIndex + 1 < totalDemo) {
        const nextEl = document.querySelector(`[data-onb-demographic="${currentIndex + 1}"]`);
        if (nextEl) scrollToElementWithOffset(nextEl, { onlyDown: true });
        return;
      }
      revealActionsIfBelowFold();
    }, 160);
  }, [cancelAutoScroll, demographicQuestions.length, revealActionsIfBelowFold, scrollToElementWithOffset]);

  React.useEffect(() => {
    if (missingQuestions.length === 0) {
      setShowMissingMarks(false);
      setFocusedMissingIndex(null);
      if (!showDemographics) setBlockedNotice('');
    }
  }, [missingQuestions.length, showDemographics]);

  React.useEffect(() => {
    if (missingDemographics.length === 0) {
      setShowMissingDemographics(false);
      setFocusedMissingDemoIndex(null);
      if (showDemographics) setBlockedNotice('');
    }
  }, [missingDemographics.length, showDemographics]);

  React.useEffect(() => {
    if (!blockedNotice) return undefined;
    const timer = window.setTimeout(() => setBlockedNotice(''), 4500);
    return () => window.clearTimeout(timer);
  }, [blockedNotice]);

  React.useEffect(() => {
    if (focusedMissingIndex == null) return undefined;
    const timer = window.setTimeout(() => setFocusedMissingIndex(null), 2400);
    return () => window.clearTimeout(timer);
  }, [focusedMissingIndex]);

  React.useEffect(() => {
    if (focusedMissingDemoIndex == null) return undefined;
    const timer = window.setTimeout(() => setFocusedMissingDemoIndex(null), 2400);
    return () => window.clearTimeout(timer);
  }, [focusedMissingDemoIndex]);

  const blockedActionLabel = retake
    ? '提交'
    : (String(nextLabel || '').includes('继续作答') ? '继续作答' : '提交');

  const showTopBlockedNotice = React.useCallback((message) => {
    setToastTop(Math.max(76, getOnboardingStickyOffset() - 4));
    setBlockedNotice(message);
  }, []);

  const jumpToMissingQuestion = React.useCallback((targetIndex) => {
    cancelAutoScroll();
    setFocusedMissingIndex(targetIndex);
    const el = document.querySelector(`[data-onb-question="${targetIndex}"]`);
    if (el) scrollToElementWithOffset(el, { onlyDown: false });
  }, [cancelAutoScroll, scrollToElementWithOffset]);

  const jumpToMissingDemographic = React.useCallback((targetIndex) => {
    cancelAutoScroll();
    setFocusedMissingDemoIndex(targetIndex);
    const el = document.querySelector(`[data-onb-demographic="${targetIndex}"]`);
    if (el) scrollToElementWithOffset(el, { onlyDown: false });
  }, [cancelAutoScroll, scrollToElementWithOffset]);

  const handleBlockedQuestionNext = React.useCallback(() => {
    cancelAutoScroll();
    if (missingQuestions.length === 0) {
      if (hasDemographics && !demographicsComplete) {
        setShowMissingDemographics(true);
        showTopBlockedNotice(`请先补全答题前的基本信息，再${blockedActionLabel}`);
        goToPhase('demographics');
      }
      return;
    }
    setShowMissingMarks(true);
    let message = '';
    if (missingQuestions.length === 1) {
      const only = missingQuestions[0];
      message = only.reason === '未作答'
        ? `第 ${only.number} 题未作答，暂不能${blockedActionLabel}`
        : `第 ${only.number} 题未填写完整（${only.reason}），暂不能${blockedActionLabel}`;
    } else if (missingQuestions.length <= 5) {
      const nums = missingQuestions.map((item) => item.number).join('、');
      const allPlain = missingQuestions.every((item) => item.reason === '未作答');
      message = `第 ${nums} 题${allPlain ? '未作答' : '未完成'}，暂不能${blockedActionLabel}`;
    } else {
      const head = missingQuestions.slice(0, 5).map((item) => item.number).join('、');
      message = `第 ${head} 题等共 ${missingQuestions.length} 题未完成，暂不能${blockedActionLabel}`;
    }
    showTopBlockedNotice(message);
    jumpToMissingQuestion(missingQuestions[0].index);
  }, [
    blockedActionLabel,
    cancelAutoScroll,
    demographicsComplete,
    hasDemographics,
    jumpToMissingQuestion,
    missingQuestions,
    showTopBlockedNotice,
  ]);

  const handleBlockedDemographicsNext = React.useCallback(() => {
    cancelAutoScroll();
    if (missingDemographics.length === 0) return;
    setShowMissingDemographics(true);
    const first = missingDemographics[0];
    const firstLabel = String(first.text || '').replace(/[？?：:\s]+$/u, '');
    const message = missingDemographics.length === 1
      ? `请先完成「${firstLabel}」后再开始答题`
      : `请先完成「${firstLabel}」等 ${missingDemographics.length} 项基本信息后再开始答题`;
    showTopBlockedNotice(message);
    jumpToMissingDemographic(first.index);
  }, [cancelAutoScroll, jumpToMissingDemographic, missingDemographics, showTopBlockedNotice]);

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
        hasConditionalQuestions ? `当前 ${visibleItems.length} 题` : `共 ${scale.total || demoTotal} 题`,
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
        你正在<strong>重新作答</strong>本量表：提交后会生成一份新的报告，原报告仍会保留。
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
  const blockedToast = blockedNotice ? (
    <div
      role="alert"
      aria-live="assertive"
      className="gxa-onb-blocked-toast"
      style={{
        position: 'fixed',
        top: toastTop,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 65,
        width: 'min(calc(100vw - 24px), 560px)',
        background: '#FFF6F4',
        border: '1px solid #EFA8A2',
        borderRadius: 8,
        padding: '10px 14px',
        boxShadow: '0 10px 28px rgba(15, 46, 95, 0.14)',
        color: '#8A2F2A',
        fontSize: 13.5,
        fontWeight: 500,
        lineHeight: 1.55,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 10,
        boxSizing: 'border-box',
      }}
    >
      <span style={{ minWidth: 0, flex: 1, wordBreak: 'break-word' }}>{blockedNotice}</span>
      <button
        type="button"
        onClick={() => setBlockedNotice('')}
        aria-label="关闭提示"
        style={{
          background: 'transparent',
          border: 'none',
          color: '#8A2F2A',
          fontSize: 16,
          lineHeight: 1,
          padding: '2px 4px',
          cursor: 'pointer',
          flexShrink: 0,
          opacity: 0.75,
        }}
      >
        ×
      </button>
    </div>
  ) : null;

  if (showDemographics) {
    const missingRequired = demographicQuestions.filter(
      (question) => question.required && isDemographicValueEmpty(demographicValues[question.id]),
    ).length;
    return (
      <div style={{ maxWidth: 900, margin: '0 auto' }}>
        {blockedToast}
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
            {demographicQuestions.map((question, idx) => (
              <ScaleDemographicField
                key={question.id}
                index={idx}
                question={question}
                value={demographicValues[question.id]}
                primary={primary}
                missing={showMissingDemographics && Boolean(missingDemographicMap[question.id])}
                focused={focusedMissingDemoIndex === idx}
                onAdvance={() => scheduleAutoScrollToDemographic(idx)}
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
          onNext={() => { setBlockedNotice(''); goToPhase('questions'); }}
          onBlockedNext={handleBlockedDemographicsNext}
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
      {blockedToast}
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
          {visibleItems.map((item, i) => {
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
            const selectedOptionHasMultiFollowUps = optionHasMultiFollowUps(selectedOption);
            const followUp = !selectedOptionHasMultiFollowUps ? selectedOption?.followUp : null;
            const followUpVal = onboardingFollowUpValue(selected);
            const followUpsVal = onboardingFollowUpsValue(selected);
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
            const numberUnboundedInteger = isDynamic && inputType === 'number'
              && isUnboundedValueNumber(numberValidation, item?.scoreMode);
            const numberPlaceholder = numberValidation.min != null && numberValidation.max != null
              ? `请填写 ${numberValidation.min}–${numberValidation.max} 之间的数字`
              : numberUnboundedInteger
                ? (numberValidation.min != null && Number(numberValidation.min) > 0
                  ? `请填写不小于 ${numberValidation.min} 的整数`
                  : '请填写 0 或正整数')
                : numberValidation.min != null
                  ? `请填写不小于 ${numberValidation.min} 的数字`
                  : numberValidation.max != null
                    ? `请填写不大于 ${numberValidation.max} 的数字`
                    : '请填写数字';
            const missingInfo = showMissingMarks ? missingQuestionMap[i] : null;
            const isMissingHighlighted = Boolean(missingInfo);
            const isFocusedMissing = focusedMissingIndex === i;
            const missingTag = isMissingHighlighted ? (
              <span style={{
                display: 'inline-block',
                marginLeft: 8,
                padding: '1px 8px',
                borderRadius: 999,
                background: '#FDE8E6',
                color: '#B42318',
                fontSize: 11.5,
                fontWeight: 600,
                lineHeight: '18px',
                verticalAlign: 'middle',
                whiteSpace: 'nowrap',
              }}>
                {missingInfo.reason === '未作答' ? '未作答' : answerIssue ? '请检查' : '请补全'}
              </span>
            ) : null;
            const missingDetailHint = isMissingHighlighted && missingInfo.reason !== '未作答' && !answerIssue ? (
              <div className="gxa-scale-hint" role="alert" style={{ marginTop: 10, paddingLeft: 38, fontSize: 12, color: '#B42318', lineHeight: 1.6 }}>
                {missingInfo.reason}
              </div>
            ) : null;
            const helpText = isDynamic ? String(item?.helpText || '').trim() : '';
            return (
            <div
              key={item?.id || i}
              data-onb-question={i}
              className="gxa-scale-question"
              style={{
                padding: '20px 16px 24px',
                background: isMissingHighlighted ? '#FFF8F7' : '#FBFAF7',
                border: isMissingHighlighted
                  ? `1.5px solid ${isFocusedMissing ? '#D1433F' : '#F0B6B1'}`
                  : '1.5px solid transparent',
                borderRadius: 6,
                scrollMarginTop: 'calc(var(--zj-session-bar-offset, 0px) + 156px)',
                transition: 'background .2s, border-color .2s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
                <div style={{ width: 26, height: 26, borderRadius: '50%', background: isMissingHighlighted ? '#C8232C' : primary, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 12, fontWeight: 600, flexShrink: 0, transition: 'background .2s' }}>
                  {i + 1}
                </div>
                {isDynamic ? (
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="gxa-scale-question-text" style={{ fontSize: 15, color: '#0F2E5F', lineHeight: 1.7, whiteSpace: 'pre-line', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                      {item.text}
                      {multiple ? (
                        <span style={{ display: 'inline-block', marginLeft: 8, padding: '0 8px', borderRadius: 10, background: `${primary}14`, color: primary, fontSize: 12, fontWeight: 600, lineHeight: '20px', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
                          多选
                        </span>
                      ) : null}
                      {!isOnboardingQuestionRequired(item) ? (
                        <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 400, color: '#8B96A8', whiteSpace: 'nowrap' }}>选填</span>
                      ) : null}
                      {missingTag}
                    </div>
                    {helpText ? (
                      <div className="gxa-scale-question-help" style={{ marginTop: 6, fontSize: 12.5, color: '#6B7A90', lineHeight: 1.6, whiteSpace: 'pre-line', wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                        {helpText}
                      </div>
                    ) : null}
                  </div>
                ) : scale.scale === 'binary' ? (
                  <div className="gxa-scale-question-text" style={{ flex: 1, minWidth: 0, fontSize: 15, color: '#0F2E5F', lineHeight: 1.7 }}>
                    请选择更符合你的选项
                    {missingTag}
                  </div>
                ) : (
                  <div className="gxa-scale-question-text" style={{ flex: 1, minWidth: 0, fontSize: 15, color: '#0F2E5F', lineHeight: 1.7, wordBreak: 'break-word', overflowWrap: 'anywhere' }}>
                    {item}
                    {missingTag}
                  </div>
                )}
              </div>

              {isDynamic && inputType === 'text' ? (
                <>
                  <div className="gxa-scale-input" style={{ paddingLeft: 38 }}>
                    <textarea
                      rows={3}
                      aria-label={item.text}
                      placeholder={
                        item.validation?.minLength != null && item.validation?.maxLength != null
                          ? `请填写 ${item.validation.minLength}–${item.validation.maxLength} 个字`
                          : item.validation?.minLength != null
                            ? `请至少填写 ${item.validation.minLength} 个字`
                            : item.validation?.maxLength != null
                              ? `最多填写 ${item.validation.maxLength} 个字`
                              : '请填写内容'
                      }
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
                  </div>
                  {issueHint}
                </>
              ) : isDynamic && inputType === 'number' ? (
                <>
                  <div className="gxa-scale-input" style={{ paddingLeft: 38 }}>
                    <input
                      type="number"
                      inputMode={numberUnboundedInteger ? 'numeric' : 'decimal'}
                      step={numberUnboundedInteger ? 1 : 'any'}
                      aria-label={item.text}
                      placeholder={numberPlaceholder}
                      min={numberValidation.min ?? (numberUnboundedInteger ? 0 : undefined)}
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
                  </div>
                  {issueHint}
                </>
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
                      const hasMultiFollowUps = optionHasMultiFollowUps(option);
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
                            if (hasMultiFollowUps) {
                              const existingMap = isOptionSelected ? followUpsVal : undefined;
                              setAns(
                                item,
                                i,
                                existingMap
                                  ? { optionId: String(optId), followUps: existingMap }
                                  : { optionId: String(optId) },
                              );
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
                            scheduleAutoScrollToQuestion(i);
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
                      if (!entry) return null;
                      if (optionHasMultiFollowUps(option)) {
                        return (
                          <ScaleMultiFollowUpFields
                            key={`follow-ups-${option.id}`}
                            fields={option.followUps}
                            optionLabel={option.label || option.text}
                            values={entry.followUps}
                            onFieldChange={(fieldId, value) => setAns(
                              item,
                              i,
                              (current) => setOnboardingMultipleFollowUpField(item, current, option.id, fieldId, value),
                            )}
                          />
                        );
                      }
                      if (!option.followUp) return null;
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
                  ) : selectedOptionHasMultiFollowUps && selectedOption?.followUps ? (
                    <ScaleMultiFollowUpFields
                      fields={selectedOption.followUps}
                      values={followUpsVal}
                      onFieldChange={(fieldId, value) => setAns(
                        item,
                        i,
                        (current) => setOnboardingSingleFollowUpField(String(selectedOptionId), current, fieldId, value),
                      )}
                    />
                  ) : followUp ? (
                    <ScaleFollowUpField
                      followUp={followUp}
                      value={followUpVal}
                      onChange={(value) => setAns(item, i, { optionId: String(selectedOptionId), followUp: value })}
                    />
                  ) : null}
                  {issueHint}
                  {missingDetailHint}
                </>
              ) : scale.scale === 'binary' ? (
                <div className="gxa-scale-options-binary" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {[item.a, item.b].map((opt, oi) => (
                    <button key={oi} type="button" onClick={() => { setAns(item, i, oi); scheduleAutoScrollToQuestion(i); }} style={{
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
                    <button key={li} type="button" onClick={() => { setAns(item, i, li); scheduleAutoScrollToQuestion(i); }} style={{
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
        {showMissingMarks && missingQuestions.length > 0 ? (
          <div
            role="alert"
            className="gxa-scale-missing-bar"
            style={{
              marginTop: 12,
              padding: '12px 14px',
              background: '#FFF6F4',
              border: '1px solid #F3C6C2',
              borderRadius: 6,
              color: '#8A2F2A',
              fontSize: 13,
              lineHeight: 1.65,
            }}
          >
            <div>
              还有 <strong>{missingQuestions.length}</strong> 题未完成，暂不能{blockedActionLabel}（点击题号定位）：
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {missingQuestions.slice(0, 10).map((entry) => (
                <button
                  key={entry.index}
                  type="button"
                  onClick={() => jumpToMissingQuestion(entry.index)}
                  style={{
                    background: '#fff',
                    color: '#B42318',
                    border: '1px solid #F0B6B1',
                    borderRadius: 999,
                    padding: '3px 10px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    lineHeight: 1.5,
                  }}
                >
                  第 {entry.number} 题
                </button>
              ))}
              {missingQuestions.length > 10 ? (
                <span style={{ fontSize: 12, color: '#8A2F2A', alignSelf: 'center', paddingLeft: 2 }}>
                  等共 {missingQuestions.length} 题
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
        {submitErrorBox}
      </div>

      <StepActions
        onBack={onBack}
        onNext={() => {
          // 基本信息不完整（如量表后来新增了必填项）时先回去补填，不提交
          if (hasDemographics && !demographicsComplete) {
            setShowMissingDemographics(true);
            goToPhase('demographics');
            return;
          }
          setBlockedNotice('');
          onSubmit();
        }}
        onBlockedNext={submitting ? undefined : handleBlockedQuestionNext}
        nextDisabled={!isComplete || submitting}
        nextHardDisabled={submitting}
        primary={primary}
        backLabel="暂存并返回"
        nextLabel={submitting ? '提交中…' : nextLabel}
      />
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

const StepActions = ({
  onBack,
  onNext,
  onBlockedNext,
  nextDisabled,
  nextHardDisabled = false,
  primary,
  backLabel = '上一步',
  nextLabel = '下一步 →',
}) => {
  const visuallyDisabled = Boolean(nextDisabled || nextHardDisabled);
  const interactiveWhileDisabled = Boolean(nextDisabled && !nextHardDisabled && typeof onBlockedNext === 'function');
  return (
    <div
      data-onb-step-actions="true"
      className="gxa-step-actions"
      style={{ display: 'flex', justifyContent: 'space-between', marginTop: 32, gap: 16 }}
    >
      <button type="button" onClick={onBack} style={{
        background: 'transparent', color: '#4A5A78', border: '1px solid #D0D6E0',
        padding: '14px 26px', borderRadius: 4, fontSize: 14, cursor: 'pointer',
        display: 'flex', alignItems: 'center', gap: 8,
      }}>← {backLabel}</button>
      <button
        type="button"
        onClick={() => {
          if (nextHardDisabled) return;
          if (nextDisabled) {
            onBlockedNext?.();
            return;
          }
          onNext?.();
        }}
        disabled={nextHardDisabled || (Boolean(nextDisabled) && !interactiveWhileDisabled)}
        aria-disabled={visuallyDisabled || undefined}
        style={{
          background: visuallyDisabled ? '#D0D6E0' : primary, color: '#fff', border: 'none',
          padding: '14px 32px', borderRadius: 4, fontSize: 15,
          cursor: nextHardDisabled ? 'not-allowed' : (interactiveWhileDisabled ? 'pointer' : (visuallyDisabled ? 'not-allowed' : 'pointer')),
          fontWeight: 500, display: 'flex', alignItems: 'center', gap: 8,
          boxShadow: visuallyDisabled ? 'none' : `0 8px 20px -8px ${primary}66`,
          transition: 'all .2s',
        }}
      >
        {nextLabel}
      </button>
    </div>
  );
};

const FormGroupTitle = ({ children, primary, icon, style = {} }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 20, ...style }}>
    <div style={{ width: 32, height: 32, borderRadius: 6, background: `${primary}0C`, color: primary, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={16}/>
    </div>
    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: '#0F2E5F', fontFamily: '"Noto Serif SC", serif', letterSpacing: 1 }}>{children}</h4>
  </div>
);

const FormField = ({ label, required, missing = false, children }) => (
  <div
    style={missing ? {
      padding: 8,
      margin: -8,
      borderRadius: 6,
      background: '#FFF8F7',
      border: '1px solid #F0B6B1',
    } : undefined}
  >
    <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 13, color: missing ? '#B42318' : '#4A5A78', marginBottom: 6, fontWeight: 500 }}>
      <span>{label}</span>
      {required && <span style={{ color: '#C8161D' }}>*</span>}
      {missing && (
        <span style={{ marginLeft: 'auto', fontSize: 11, color: '#B42318', fontWeight: 600 }}>请填写</span>
      )}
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
  <select value={value || ''} onChange={e => onChange(e.target.value)} style={{ ...fieldStyle, appearance: 'none', backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%234A5A78\' stroke-width=\'2\'%3E%3Cpath d=\'M6 9l6 6 6-6\'/%3E%3C/svg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 14px center', paddingRight: 36 }}>
    <option value="">请选择</option>
    {options.map(opt => <option key={opt} value={opt}>{opt}</option>)}
  </select>
);

export default OnboardingAssessment;
export { OnboardingAssessment };
