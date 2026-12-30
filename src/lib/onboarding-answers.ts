import type {
  EnterpriseAnswerValue,
  EnterpriseChoiceAnswer,
  EnterpriseOptionFollowUp,
  EnterpriseOptionFollowUpAggregate,
  EnterpriseOptionFollowUpField,
  EnterpriseQuestionInputType,
  EnterpriseQuestionValidation,
  EnterpriseQuestionVisibilityRule,
  EnterpriseScoreMode,
} from "@/lib/enterprise-assessments";

export interface OnboardingDynamicOption {
  id: string;
  text?: string;
  label?: string;
  followUp?: EnterpriseOptionFollowUp;
  followUps?: EnterpriseOptionFollowUpField[];
  followUpAggregate?: EnterpriseOptionFollowUpAggregate;
}

export interface OnboardingDynamicQuestion {
  id: string;
  text: string;
  helpText?: string;
  required?: boolean;
  inputType?: EnterpriseQuestionInputType;
  /** 选择题是否多选；缺省为单选 */
  multiple?: boolean;
  scoreMode?: EnterpriseScoreMode;
  validation?: EnterpriseQuestionValidation;
  visibleWhen?: EnterpriseQuestionVisibilityRule;
  options?: OnboardingDynamicOption[];
}

type OnboardingOption = OnboardingDynamicOption;

/** 选择题里的一个已选项：选项 ID，以及该选项单项或多项追问的填写内容。 */
export interface OnboardingChoiceEntry {
  optionId: string;
  followUp?: string | number;
  followUps?: Record<string, string | number>;
}

export function getOnboardingQuestionInputType(
  question?: OnboardingDynamicQuestion | null,
): EnterpriseQuestionInputType {
  return question?.inputType || "choice";
}

export function isOnboardingQuestionRequired(
  question?: OnboardingDynamicQuestion | null,
): boolean {
  return question?.required !== false;
}

/** 多选题：选择题且后台主动设置了多选（缺省为单选）。 */
export function isOnboardingMultipleQuestion(
  question?: OnboardingDynamicQuestion | null,
): boolean {
  return getOnboardingQuestionInputType(question) === "choice" && question?.multiple === true;
}

export function optionHasMultiFollowUps(option?: OnboardingOption | null): boolean {
  return Boolean(option && Array.isArray(option.followUps) && option.followUps.length > 0);
}

export function optionHasAnyFollowUp(option?: OnboardingOption | null): boolean {
  return Boolean(option?.followUp) || optionHasMultiFollowUps(option);
}

export function isUnboundedValueNumber(
  validation?: EnterpriseQuestionValidation,
  scoreMode?: EnterpriseScoreMode,
): boolean {
  return scoreMode === "value" && validation?.max == null;
}

function normalizeFollowUpsMap(raw: unknown): Record<string, string | number> | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return undefined;
  }
  const map: Record<string, string | number> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof val === "string" || (typeof val === "number" && Number.isFinite(val))) {
      map[key] = val;
    }
  }
  return Object.keys(map).length > 0 ? map : undefined;
}

export function selectedOnboardingOptionId(
  answer: unknown,
): string | number | undefined {
  if (typeof answer === "string" || typeof answer === "number") return answer;
  if (
    answer &&
    typeof answer === "object" &&
    !Array.isArray(answer) &&
    "optionId" in answer &&
    typeof (answer as { optionId?: unknown }).optionId === "string"
  ) {
    return (answer as { optionId: string }).optionId;
  }
  return undefined;
}

export function onboardingFollowUpValue(
  answer: unknown,
): string | number | undefined {
  if (answer && typeof answer === "object" && !Array.isArray(answer) && "optionId" in answer) {
    const raw = (answer as { followUp?: unknown }).followUp;
    if (typeof raw === "string" || (typeof raw === "number" && Number.isFinite(raw))) return raw;
  }
  return undefined;
}

export function onboardingFollowUpsValue(
  answer: unknown,
): Record<string, string | number> | undefined {
  if (answer && typeof answer === "object" && !Array.isArray(answer) && "optionId" in answer) {
    return normalizeFollowUpsMap((answer as { followUps?: unknown }).followUps);
  }
  return undefined;
}

function parseChoiceEntry(entry: unknown): OnboardingChoiceEntry | null {
  if (typeof entry === "string" || typeof entry === "number") {
    return { optionId: String(entry) };
  }
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const record = entry as { optionId?: unknown; followUp?: unknown; followUps?: unknown };
    if (typeof record.optionId === "string") {
      const next: OnboardingChoiceEntry = { optionId: record.optionId };
      if (
        typeof record.followUp === "string" ||
        (typeof record.followUp === "number" && Number.isFinite(record.followUp))
      ) {
        next.followUp = record.followUp;
      }
      const followUps = normalizeFollowUpsMap(record.followUps);
      if (followUps) {
        next.followUps = followUps;
      }
      return next;
    }
  }
  return null;
}

/**
 * 选择题作答里的全部已选项。多选题的作答是数组；单个值（例如题目改成多选前留下的草稿）
 * 按一个已选项处理。
 */
export function onboardingChoiceEntries(answer: unknown): OnboardingChoiceEntry[] {
  if (answer == null || answer === "") return [];
  const raw = Array.isArray(answer) ? answer : [answer];
  return raw
    .map(parseChoiceEntry)
    .filter((entry): entry is OnboardingChoiceEntry => entry !== null);
}

function questionOptions(question: OnboardingDynamicQuestion): OnboardingOption[] {
  return Array.isArray(question.options) ? question.options : [];
}

/** 草稿里保存的选项作答：无追问的选项只存 ID，单追问存 { optionId, followUp }，多追问存 { optionId, followUps }。 */
function storedChoiceEntry(
  option: OnboardingOption,
  entry: OnboardingChoiceEntry | undefined,
): EnterpriseChoiceAnswer {
  if (optionHasMultiFollowUps(option)) {
    const followUps = entry?.followUps;
    return followUps && Object.keys(followUps).length > 0
      ? { optionId: option.id, followUps }
      : { optionId: option.id };
  }
  if (!option.followUp) return option.id;
  const followUp = entry?.followUp;
  return followUp === undefined || followUp === ""
    ? { optionId: option.id }
    : { optionId: option.id, followUp };
}

/** 按题目里的选项顺序重排已选项，并丢掉题目里已不存在的选项。 */
function orderedMultipleAnswer(
  question: OnboardingDynamicQuestion,
  entries: Map<string, OnboardingChoiceEntry>,
): EnterpriseChoiceAnswer[] {
  return questionOptions(question)
    .filter((option) => entries.has(option.id))
    .map((option) => storedChoiceEntry(option, entries.get(option.id)));
}

function entryMap(answer: unknown): Map<string, OnboardingChoiceEntry> {
  return new Map(onboardingChoiceEntries(answer).map((entry) => [entry.optionId, entry]));
}

/**
 * 多选题勾选 / 取消一个选项。返回新的作答数组（按选项顺序），其他已选项的追问内容保留；
 * 全部取消时返回空数组（而不是删掉作答），这样云端暂存也会被覆盖成“未作答”。
 */
export function toggleOnboardingMultipleOption(
  question: OnboardingDynamicQuestion,
  answer: unknown,
  optionId: string,
): EnterpriseChoiceAnswer[] {
  const entries = entryMap(answer);
  if (entries.has(optionId)) {
    entries.delete(optionId);
  } else {
    entries.set(optionId, { optionId });
  }
  return orderedMultipleAnswer(question, entries);
}

/** 多选题填写某个已选项的单项追问。 */
export function setOnboardingMultipleFollowUp(
  question: OnboardingDynamicQuestion,
  answer: unknown,
  optionId: string,
  followUp: string | number | undefined,
): EnterpriseChoiceAnswer[] {
  const entries = entryMap(answer);
  if (entries.has(optionId)) {
    entries.set(optionId, followUp === undefined ? { optionId } : { optionId, followUp });
  }
  return orderedMultipleAnswer(question, entries);
}

/** 多选题填写某个已选项的多项追问中的某个字段。 */
export function setOnboardingMultipleFollowUpField(
  question: OnboardingDynamicQuestion,
  answer: unknown,
  optionId: string,
  fieldId: string,
  value: string | number | undefined,
): EnterpriseChoiceAnswer[] {
  const entries = entryMap(answer);
  const current = entries.get(optionId);
  if (current) {
    const nextMap = { ...(current.followUps || {}) };
    if (value === undefined || value === "") {
      delete nextMap[fieldId];
    } else {
      nextMap[fieldId] = value;
    }
    entries.set(
      optionId,
      Object.keys(nextMap).length > 0
        ? { optionId, followUps: nextMap }
        : { optionId },
    );
  }
  return orderedMultipleAnswer(question, entries);
}

/** 单选题填写多项追问中的某个字段。 */
export function setOnboardingSingleFollowUpField(
  optionId: string,
  answer: unknown,
  fieldId: string,
  value: string | number | undefined,
): EnterpriseChoiceAnswer {
  const current =
    selectedOnboardingOptionId(answer) === optionId
      ? onboardingFollowUpsValue(answer) || {}
      : {};
  const nextMap = { ...current };
  if (value === undefined || value === "") {
    delete nextMap[fieldId];
  } else {
    nextMap[fieldId] = value;
  }
  return Object.keys(nextMap).length > 0
    ? { optionId, followUps: nextMap }
    : { optionId };
}

function validText(
  value: unknown,
  validation?: EnterpriseQuestionValidation,
): boolean {
  if (typeof value !== "string" || !value.trim()) return false;
  if (
    validation?.minLength != null &&
    value.length < Number(validation.minLength)
  ) {
    return false;
  }
  if (
    validation?.maxLength != null &&
    value.length > Number(validation.maxLength)
  ) {
    return false;
  }
  return true;
}

function validNumber(
  value: unknown,
  validation?: EnterpriseQuestionValidation,
  scoreMode?: EnterpriseScoreMode,
): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (validation?.min != null && value < Number(validation.min)) return false;
  if (validation?.max != null) {
    if (value > Number(validation.max)) return false;
  } else if (scoreMode === "value") {
    if (value < 0 || !Number.isInteger(value)) return false;
  }
  return true;
}

function isSingleFollowUpValid(cfg: EnterpriseOptionFollowUp, value: unknown): boolean {
  if (value == null || value === "") return !cfg.required;
  if (cfg.inputType === "text") {
    return validText(value, cfg.validation);
  }
  return validNumber(value, cfg.validation, cfg.scoreMode);
}

/** 已选项的追问是否填写合规：支持多追问（followUps）与单追问（followUp）。 */
function isFollowUpValueValid(
  option: OnboardingOption,
  followUp: unknown,
  followUps?: Record<string, string | number>,
): boolean {
  if (optionHasMultiFollowUps(option)) {
    const map = followUps || {};
    return option.followUps!.every((field) => isSingleFollowUpValid(field, map[field.id]));
  }
  if (!option.followUp) return true;
  return isSingleFollowUpValid(option.followUp, followUp);
}

export function isDynamicQuestionAnswered(
  question: OnboardingDynamicQuestion,
  answer: unknown,
): boolean {
  if (answer == null || answer === "") return false;
  const inputType = getOnboardingQuestionInputType(question);
  if (inputType === "text") {
    return (
      typeof answer === "object" &&
      "text" in (answer as Record<string, unknown>) &&
      validText((answer as { text?: unknown }).text, question.validation)
    );
  }
  if (inputType === "number") {
    return (
      typeof answer === "object" &&
      "number" in (answer as Record<string, unknown>) &&
      validNumber((answer as { number?: unknown }).number, question.validation, question.scoreMode)
    );
  }

  const options = questionOptions(question);
  if (isOnboardingMultipleQuestion(question)) {
    // 多选：至少选一项，选项都要存在且不重复，每个已选项的追问都要合规
    const entries = onboardingChoiceEntries(answer);
    if (entries.length === 0) return false;
    const seen = new Set<string>();
    return entries.every((entry) => {
      const option = options.find((item) => item.id === entry.optionId);
      if (!option || seen.has(entry.optionId)) return false;
      seen.add(entry.optionId);
      return isFollowUpValueValid(option, entry.followUp, entry.followUps);
    });
  }
  // 单选：数组是题目改成单选前留下的多选草稿，按未作答处理
  if (Array.isArray(answer)) return false;
  const entry = parseChoiceEntry(answer);
  if (!entry) return false;
  const option = options.find((item) => item.id === entry.optionId);
  return Boolean(option) && isFollowUpValueValid(option as OnboardingOption, entry.followUp, entry.followUps);
}

function numberRangeText(
  validation?: EnterpriseQuestionValidation,
  scoreMode?: EnterpriseScoreMode,
): string {
  const min = validation?.min;
  const max = validation?.max;
  if (min != null && max != null) return `请填写 ${min}–${max} 之间的数字`;
  if (max == null && scoreMode === "value") {
    if (min != null && Number(min) > 0) return `请填写不小于 ${min} 的整数`;
    return "请填写 0 或正整数";
  }
  if (min != null) return `请填写不小于 ${min} 的数字`;
  if (max != null) return `请填写不大于 ${max} 的数字`;
  return "请填写有效的数字";
}

function textLengthText(validation?: EnterpriseQuestionValidation): string {
  const min = validation?.minLength;
  const max = validation?.maxLength;
  if (min != null && max != null) return `请填写 ${min}–${max} 个字`;
  if (min != null) return `请至少填写 ${min} 个字`;
  if (max != null) return `最多填写 ${max} 个字`;
  return "请填写内容";
}

function isBlank(value: unknown): boolean {
  return value == null || (typeof value === "string" && !value.trim());
}

function describeSingleFollowUpIssue(
  cfg: EnterpriseOptionFollowUp,
  value: unknown,
  optionName: string,
): string {
  if (isBlank(value) || isSingleFollowUpValid(cfg, value)) return "";
  const rule =
    cfg.inputType === "number"
      ? numberRangeText(cfg.validation, cfg.scoreMode)
      : textLengthText(cfg.validation);
  return `「${optionName}」${cfg.label ? `的${cfg.label}` : ""}：${rule}`;
}

/**
 * 已经填写、但不符合限制时的提示（数字超出范围、非负整数限制、字数不够等）；未填写或已合规时返回空字符串。
 * 必填追问没填不在这里提示：追问框本身已标注“必填”。
 */
export function describeDynamicAnswerIssue(
  question: OnboardingDynamicQuestion,
  answer: unknown,
): string {
  if (answer == null || answer === "" || isDynamicQuestionAnswered(question, answer)) return "";
  const inputType = getOnboardingQuestionInputType(question);
  if (inputType === "text") {
    const text = typeof answer === "object" ? (answer as { text?: unknown }).text : undefined;
    return isBlank(text) ? "" : textLengthText(question.validation);
  }
  if (inputType === "number") {
    const number = typeof answer === "object" ? (answer as { number?: unknown }).number : undefined;
    return typeof number === "number" && Number.isFinite(number)
      ? numberRangeText(question.validation, question.scoreMode)
      : "";
  }
  const options = questionOptions(question);
  const entries = isOnboardingMultipleQuestion(question)
    ? onboardingChoiceEntries(answer)
    : Array.isArray(answer)
      ? []
      : onboardingChoiceEntries(answer);
  for (const entry of entries) {
    const option = options.find((item) => item.id === entry.optionId);
    if (!option) continue;
    const name = option.label || option.text || "该选项";
    if (optionHasMultiFollowUps(option)) {
      const map = entry.followUps || {};
      for (const field of option.followUps!) {
        const msg = describeSingleFollowUpIssue(field, map[field.id], name);
        if (msg) return msg;
      }
      continue;
    }
    if (option.followUp) {
      const msg = describeSingleFollowUpIssue(option.followUp, entry.followUp, name);
      if (msg) return msg;
    }
  }
  return "";
}

/** 供漏题提示使用的具体原因：优先展示校验错误或缺失的必填追问项名称，否则返回“未作答”。 */
export function describeDynamicMissingReason(
  question: OnboardingDynamicQuestion,
  answer: unknown,
): string {
  const issue = describeDynamicAnswerIssue(question, answer);
  if (issue) return issue;
  if (getOnboardingQuestionInputType(question) === "choice") {
    const options = questionOptions(question);
    const entries = isOnboardingMultipleQuestion(question)
      ? onboardingChoiceEntries(answer)
      : Array.isArray(answer)
        ? []
        : onboardingChoiceEntries(answer);
    for (const entry of entries) {
      const option = options.find((item) => item.id === entry.optionId);
      if (!option) continue;
      if (optionHasMultiFollowUps(option)) {
        const map = entry.followUps || {};
        const missingField = option.followUps!.find(
          (field) => field.required && isBlank(map[field.id]),
        );
        if (missingField) {
          return missingField.label ? `请填写「${missingField.label}」` : "请补充所选选项的必填说明";
        }
      } else if (option.followUp?.required && isBlank(entry.followUp)) {
        return option.followUp.label
          ? `请填写「${option.followUp.label}」`
          : "请补充所选选项的必填说明";
      }
    }
  }
  return "未作答";
}

function serializeFollowUpScalar(cfg: EnterpriseOptionFollowUp, value: unknown): string | number {
  if (cfg.inputType === "number") {
    const num = Number(value);
    if (cfg.validation?.max == null && cfg.scoreMode === "value" && Number.isInteger(num)) {
      return Math.trunc(num);
    }
    return num;
  }
  return String(value);
}

function serializedChoiceEntry(
  option: OnboardingOption,
  entry: OnboardingChoiceEntry,
): EnterpriseChoiceAnswer {
  if (optionHasMultiFollowUps(option)) {
    const map = entry.followUps || {};
    const cleaned: Record<string, string | number> = {};
    for (const field of option.followUps!) {
      const val = map[field.id];
      if (val == null || val === "") continue;
      cleaned[field.id] = serializeFollowUpScalar(field, val);
    }
    return Object.keys(cleaned).length > 0
      ? { optionId: option.id, followUps: cleaned }
      : { optionId: option.id };
  }
  if (!option.followUp) return option.id;
  if (entry.followUp == null || entry.followUp === "") return { optionId: option.id };
  return {
    optionId: option.id,
    followUp: serializeFollowUpScalar(option.followUp, entry.followUp),
  };
}

export function serializeDynamicQuestionAnswer(
  question: OnboardingDynamicQuestion,
  answer: unknown,
): EnterpriseAnswerValue | undefined {
  if (!isDynamicQuestionAnswered(question, answer)) return undefined;
  const inputType = getOnboardingQuestionInputType(question);
  if (inputType === "text") {
    return { text: String((answer as { text: string }).text) };
  }
  if (inputType === "number") {
    const num = Number((answer as { number: number }).number);
    return {
      number:
        question.validation?.max == null && question.scoreMode === "value" && Number.isInteger(num)
          ? Math.trunc(num)
          : num,
    };
  }
  const options = questionOptions(question);
  if (isOnboardingMultipleQuestion(question)) {
    const entries = entryMap(answer);
    return options
      .filter((option) => entries.has(option.id))
      .map((option) => serializedChoiceEntry(option, entries.get(option.id) as OnboardingChoiceEntry));
  }
  const entry = parseChoiceEntry(answer) as OnboardingChoiceEntry;
  const option = options.find((item) => item.id === entry.optionId) as OnboardingOption;
  return serializedChoiceEntry(option, entry);
}

// ==================== 题目条件显隐（visibleWhen） ====================

function extractSelectedOptionIdsForVisibility(
  question: OnboardingDynamicQuestion,
  answer: unknown,
): string[] {
  if (answer == null || answer === "" || getOnboardingQuestionInputType(question) !== "choice") {
    return [];
  }
  if (!isOnboardingMultipleQuestion(question) && Array.isArray(answer)) {
    return [];
  }
  const validOptionIds = new Set(questionOptions(question).map((opt) => String(opt.id)));
  const ids: string[] = [];
  for (const entry of onboardingChoiceEntries(answer)) {
    const optionId = String(entry.optionId || "");
    if (!optionId) continue;
    if (validOptionIds.size > 0 && !validOptionIds.has(optionId)) continue;
    if (!ids.includes(optionId)) {
      ids.push(optionId);
    }
  }
  return ids;
}

/**
 * 判断题目在当前作答下是否可见（与后端 assessment_scoring_service.is_question_visible 一致）。
 * 未配置 visibleWhen 时始终可见；前置题未答或自身不可见时隐藏本题。
 */
export function isOnboardingQuestionVisible(
  question: OnboardingDynamicQuestion,
  questions: OnboardingDynamicQuestion[],
  answers: Record<string, unknown> | undefined | null,
  visiting = new Set<string>(),
): boolean {
  const rule = question?.visibleWhen;
  if (!rule || typeof rule !== "object") return true;
  const qid = String(question.id || "");
  if (qid && visiting.has(qid)) return false;
  const targetId = String(rule.questionId || "");
  if (!targetId) return false;
  const target = questions.find((item) => String(item?.id || "") === targetId);
  if (!target) return false;
  const nextVisiting = new Set(visiting);
  if (qid) nextVisiting.add(qid);
  if (!isOnboardingQuestionVisible(target, questions, answers, nextVisiting)) {
    return false;
  }
  const map = answers && typeof answers === "object" ? answers : {};
  const selected = extractSelectedOptionIdsForVisibility(target, map[targetId]);
  if (selected.length === 0) {
    return false;
  }
  const optionSet = new Set((Array.isArray(rule.optionIds) ? rule.optionIds : []).map(String));
  if (rule.operator === "in") {
    return selected.some((id) => optionSet.has(id));
  }
  if (rule.operator === "not_in") {
    return selected.every((id) => !optionSet.has(id));
  }
  return false;
}

/** 当前作答下全部可见题目（保持原题序）。 */
export function getVisibleOnboardingQuestions<T extends OnboardingDynamicQuestion>(
  questions: T[],
  answers: Record<string, unknown> | undefined | null,
): T[] {
  if (!Array.isArray(questions) || questions.length === 0) return [];
  if (!questions.some((question) => Boolean(question?.visibleWhen))) {
    return questions;
  }
  return questions.filter((question) =>
    isOnboardingQuestionVisible(question, questions, answers),
  );
}

/** 仅保留当前可见题目的作答（避免切换分支后，旧隐藏题残留作答被误提交）。 */
export function filterVisibleOnboardingAnswers(
  questions: OnboardingDynamicQuestion[],
  answers: Record<string, unknown> | undefined | null,
): Record<string, unknown> {
  const map = answers && typeof answers === "object" ? answers : {};
  if (!Array.isArray(questions) || !questions.some((question) => Boolean(question?.visibleWhen))) {
    return map;
  }
  const filtered: Record<string, unknown> = {};
  for (const question of questions) {
    if (!question?.id) continue;
    if (!isOnboardingQuestionVisible(question, questions, filtered)) {
      continue;
    }
    if (question.id in map) {
      filtered[question.id] = map[question.id];
    }
  }
  return filtered;
}
