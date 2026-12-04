/**
 * 量表自带的人口学题（性别、职业等）：答题前填写，提交时随答卷交给后端，
 * 后端据此选用对应的人口学计分方案。校验规则与 EAP 端、后端 validate_submission_answers 一致。
 *
 * 暂存位置：该量表作答里的保留键 `__demographics`（题目 ID 只能以字母或数字开头，不会冲突），
 * 每次整份写入，随作答一起同步云端；作答统计、续答定位只看题目，不受影响。
 */

export type DemographicValue = string | number | boolean;
export type DemographicInputType = "single" | "multiple" | "text" | "number" | "date";

export interface DemographicOption {
  id: string;
  text: string;
  value: DemographicValue;
}

export interface DemographicValidation {
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export interface DemographicQuestion {
  id: string;
  text: string;
  helpText?: string;
  inputType: DemographicInputType;
  required: boolean;
  options?: DemographicOption[];
  validation?: DemographicValidation;
}

export type DemographicAnswers = Record<string, unknown>;

/** 作答里存放人口学答案的保留键。 */
export const DEMOGRAPHICS_ANSWER_KEY = "__demographics";

const INPUT_TYPES: ReadonlySet<string> = new Set(["single", "multiple", "text", "number", "date"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDemographicScalar(value: unknown): value is DemographicValue {
  return (
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

/** 接口下发的人口学题：只保留结构完整、题型支持的题（选择题至少有一个有效选项）。 */
export function normalizeDemographicQuestions(raw: unknown): DemographicQuestion[] {
  if (!Array.isArray(raw)) return [];
  const questions: DemographicQuestion[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const inputType = String(item.inputType || "");
    if (!id || !INPUT_TYPES.has(inputType)) continue;
    const question: DemographicQuestion = {
      id,
      text: String(item.text || id),
      inputType: inputType as DemographicInputType,
      required: item.required === true,
    };
    if (typeof item.helpText === "string" && item.helpText.trim()) {
      question.helpText = item.helpText;
    }
    if (inputType === "single" || inputType === "multiple") {
      const options = (Array.isArray(item.options) ? item.options : [])
        .filter((option): option is Record<string, unknown> => isPlainObject(option))
        .filter((option) => typeof option.id === "string" && isDemographicScalar(option.value))
        .map((option) => ({
          id: String(option.id),
          text: String(option.text ?? option.id),
          value: option.value as DemographicValue,
        }));
      if (!options.length) continue;
      question.options = options;
    }
    if (isPlainObject(item.validation)) {
      question.validation = item.validation as DemographicValidation;
    }
    questions.push(question);
  }
  return questions;
}

/** 从某个量表的作答里取出人口学答案（没有时为空对象）。 */
export function readDemographicAnswers(answers: unknown): DemographicAnswers {
  if (!isPlainObject(answers)) return {};
  const stored = answers[DEMOGRAPHICS_ANSWER_KEY];
  return isPlainObject(stored) ? { ...stored } : {};
}

/** 未填写：空值、空字符串（含只有空格）、空数组。 */
export function isDemographicValueEmpty(value: unknown): boolean {
  if (value == null) return true;
  if (typeof value === "string") return value.trim() === "";
  return Array.isArray(value) && value.length === 0;
}

/** 与后端 _same_scalar 一致：布尔只和布尔相等，数字按数值相等，其它要求类型一致。 */
export function sameDemographicValue(left: unknown, right: DemographicValue): boolean {
  if (typeof left === "boolean" || typeof right === "boolean") {
    return typeof left === "boolean" && typeof right === "boolean" && left === right;
  }
  if (typeof left === "number" && typeof right === "number") {
    return left === right;
  }
  return typeof left === typeof right && left === right;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * 已填写但不合规时的提示（与后端的人口学校验一致）；未填写或已合规时返回空字符串。
 */
export function demographicValueIssue(question: DemographicQuestion, value: unknown): string {
  if (isDemographicValueEmpty(value)) return "";
  const options = question.options ?? [];
  switch (question.inputType) {
    case "single":
      if (!options.some((option) => sameDemographicValue(value, option.value))) {
        return "请选择有效的选项";
      }
      break;
    case "multiple": {
      if (!Array.isArray(value)) return "请选择有效的选项";
      if (value.some((item) => !options.some((option) => sameDemographicValue(item, option.value)))) {
        return "包含无效的选项";
      }
      if (new Set(value.map((item) => JSON.stringify(item))).size !== value.length) {
        return "选项不能重复";
      }
      break;
    }
    case "text":
      if (typeof value !== "string") return "请填写文字";
      break;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) return "请填写有效的数字";
      break;
    case "date":
      if (typeof value !== "string" || !isIsoDate(value)) return "请选择有效的日期";
      break;
    default:
      return "暂不支持该题型";
  }

  const validation = question.validation ?? {};
  if (typeof value === "number") {
    if (validation.min != null && value < Number(validation.min)) {
      return `不能小于 ${validation.min}`;
    }
    if (validation.max != null && value > Number(validation.max)) {
      return `不能大于 ${validation.max}`;
    }
  }
  if (typeof value === "string" || Array.isArray(value)) {
    const unit = typeof value === "string" ? "个字" : "项";
    const verb = typeof value === "string" ? "填写" : "选择";
    if (validation.minLength != null && value.length < Number(validation.minLength)) {
      return `至少${verb} ${validation.minLength} ${unit}`;
    }
    if (validation.maxLength != null && value.length > Number(validation.maxLength)) {
      return `最多${verb} ${validation.maxLength} ${unit}`;
    }
  }
  if (validation.pattern && typeof value === "string") {
    try {
      if (!new RegExp(`^(?:${validation.pattern})$`).test(value)) return "格式不正确";
    } catch {
      // 规则在浏览器里无法解析时交给服务端校验
    }
  }
  return "";
}

/** 必填题都已填写，且已填写的都合规。 */
export function areDemographicAnswersComplete(
  questions: DemographicQuestion[],
  answers: DemographicAnswers | undefined | null,
): boolean {
  const values = answers ?? {};
  return questions.every((question) => {
    const value = values[question.id];
    if (isDemographicValueEmpty(value)) return !question.required;
    return demographicValueIssue(question, value) === "";
  });
}

/** 提交前整理：只保留本量表的人口学题，去掉未填写的值。 */
export function cleanDemographicAnswers(
  questions: DemographicQuestion[],
  answers: DemographicAnswers | undefined | null,
): DemographicAnswers {
  const values = answers ?? {};
  const cleaned: DemographicAnswers = {};
  for (const question of questions) {
    const value = values[question.id];
    if (!isDemographicValueEmpty(value)) {
      cleaned[question.id] = value;
    }
  }
  return cleaned;
}

/** 写入一道题的答案：未填写时去掉这一项（整份对象随作答同步，旧值不会残留）。 */
export function withDemographicAnswer(
  answers: DemographicAnswers | undefined | null,
  questionId: string,
  value: unknown,
): DemographicAnswers {
  const next: DemographicAnswers = { ...(answers ?? {}) };
  if (isDemographicValueEmpty(value)) {
    delete next[questionId];
  } else {
    next[questionId] = value;
  }
  return next;
}

/** 已填写内容的一行摘要，如“性别：女 · 职业：医生、护士”；未填写的题不列出。 */
export function summarizeDemographicAnswers(
  questions: DemographicQuestion[],
  answers: DemographicAnswers | undefined | null,
): string {
  const values = answers ?? {};
  const optionText = (question: DemographicQuestion, value: unknown) =>
    question.options?.find((option) => sameDemographicValue(value, option.value))?.text ?? String(value);
  return questions
    .filter((question) => !isDemographicValueEmpty(values[question.id]))
    .map((question) => {
      const value = values[question.id];
      const text =
        question.inputType === "multiple" && Array.isArray(value)
          ? value.map((item) => optionText(question, item)).join("、")
          : question.inputType === "single"
            ? optionText(question, value)
            : String(value);
      const label = question.text.replace(/[？?：:\s]+$/u, "");
      return `${label}：${text}`;
    })
    .join(" · ");
}
