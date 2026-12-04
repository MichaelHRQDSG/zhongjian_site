import type {
  EnterpriseAnswerValue,
  EnterpriseChoiceAnswer,
  EnterpriseOptionFollowUp,
  EnterpriseQuestionInputType,
  EnterpriseQuestionValidation,
} from "@/lib/enterprise-assessments";

export interface OnboardingDynamicQuestion {
  id: string;
  text: string;
  helpText?: string;
  required?: boolean;
  inputType?: EnterpriseQuestionInputType;
  /** 选择题是否多选；缺省为单选 */
  multiple?: boolean;
  validation?: EnterpriseQuestionValidation;
  options?: Array<{
    id: string;
    text?: string;
    label?: string;
    followUp?: EnterpriseOptionFollowUp;
  }>;
}

type OnboardingOption = NonNullable<OnboardingDynamicQuestion["options"]>[number];

/** 选择题里的一个已选项：选项 ID，以及该选项追问的填写内容。 */
export interface OnboardingChoiceEntry {
  optionId: string;
  followUp?: string | number;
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

export function selectedOnboardingOptionId(
  answer: unknown,
): string | number | undefined {
  if (typeof answer === "string" || typeof answer === "number") return answer;
  if (
    answer &&
    typeof answer === "object" &&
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
  if (answer && typeof answer === "object" && "optionId" in answer) {
    const raw = (answer as { followUp?: unknown }).followUp;
    if (typeof raw === "string" || typeof raw === "number") return raw;
  }
  return undefined;
}

function parseChoiceEntry(entry: unknown): OnboardingChoiceEntry | null {
  if (typeof entry === "string" || typeof entry === "number") {
    return { optionId: String(entry) };
  }
  if (entry && typeof entry === "object" && !Array.isArray(entry)) {
    const record = entry as { optionId?: unknown; followUp?: unknown };
    if (typeof record.optionId === "string") {
      const followUp = record.followUp;
      return typeof followUp === "string" || typeof followUp === "number"
        ? { optionId: record.optionId, followUp }
        : { optionId: record.optionId };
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

/** 草稿里保存的选项作答：无追问的选项只存 ID，有追问的选项存 { optionId, followUp }。 */
function storedChoiceEntry(
  option: OnboardingOption,
  followUp: string | number | undefined,
): EnterpriseChoiceAnswer {
  if (!option.followUp) return option.id;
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
    .map((option) => storedChoiceEntry(option, entries.get(option.id)?.followUp));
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

/** 多选题填写某个已选项的追问。 */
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
): boolean {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  if (validation?.min != null && value < Number(validation.min)) return false;
  if (validation?.max != null && value > Number(validation.max)) return false;
  return true;
}

/** 已选项的追问是否填写合规：必填追问必须填写；选填追问不填可以，填了要符合限制。 */
function isFollowUpValueValid(option: OnboardingOption, followUp: unknown): boolean {
  if (!option.followUp) return true;
  if (followUp == null || followUp === "") return !option.followUp.required;
  if (option.followUp.inputType === "text") {
    return validText(followUp, option.followUp.validation);
  }
  return validNumber(followUp, option.followUp.validation);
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
      validNumber((answer as { number?: unknown }).number, question.validation)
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
      return isFollowUpValueValid(option, entry.followUp);
    });
  }
  // 单选：数组是题目改成单选前留下的多选草稿，按未作答处理
  if (Array.isArray(answer)) return false;
  const entry = parseChoiceEntry(answer);
  if (!entry) return false;
  const option = options.find((item) => item.id === entry.optionId);
  return Boolean(option) && isFollowUpValueValid(option as OnboardingOption, entry.followUp);
}

function numberRangeText(validation?: EnterpriseQuestionValidation): string {
  const min = validation?.min;
  const max = validation?.max;
  if (min != null && max != null) return `请填写 ${min}–${max} 之间的数字`;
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

/**
 * 已经填写、但不符合限制时的提示（数字超出范围、字数不够等）；未填写或已合规时返回空字符串。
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
      ? numberRangeText(question.validation)
      : "";
  }
  const options = questionOptions(question);
  for (const entry of onboardingChoiceEntries(answer)) {
    const option = options.find((item) => item.id === entry.optionId);
    if (!option?.followUp || isBlank(entry.followUp)) continue;
    if (isFollowUpValueValid(option, entry.followUp)) continue;
    const name = option.label || option.text || "该选项";
    const rule =
      option.followUp.inputType === "number"
        ? numberRangeText(option.followUp.validation)
        : textLengthText(option.followUp.validation);
    return `「${name}」${option.followUp.label ? `的${option.followUp.label}` : ""}：${rule}`;
  }
  return "";
}

function serializedChoiceEntry(
  option: OnboardingOption,
  followUp: unknown,
): EnterpriseChoiceAnswer {
  if (!option.followUp) return option.id;
  if (followUp == null || followUp === "") return { optionId: option.id };
  return {
    optionId: option.id,
    followUp:
      option.followUp.inputType === "number"
        ? Number(followUp)
        : String(followUp),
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
    return { number: Number((answer as { number: number }).number) };
  }
  const options = questionOptions(question);
  if (isOnboardingMultipleQuestion(question)) {
    const entries = entryMap(answer);
    return options
      .filter((option) => entries.has(option.id))
      .map((option) => serializedChoiceEntry(option, entries.get(option.id)?.followUp));
  }
  const entry = parseChoiceEntry(answer) as OnboardingChoiceEntry;
  const option = options.find((item) => item.id === entry.optionId) as OnboardingOption;
  return serializedChoiceEntry(option, entry.followUp);
}
