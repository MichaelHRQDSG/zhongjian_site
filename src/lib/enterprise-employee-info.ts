/** 企业站员工基本信息：字段配置解析、完整性判断与空表单。 */

export interface EmployeeInfoFieldConfig {
  analysis: boolean;
  required: boolean;
  options: string[];
}

export type EmployeeInfoFieldConfigMap = Record<string, EmployeeInfoFieldConfig>;

export const DEFAULT_EMPLOYEE_INFO_REQUIRED = [
  "empNo",
  "name",
  "gender",
  "age",
  "dept",
  "post",
  "category",
  "workLoc",
] as const;

export const DEFAULT_EMPLOYEE_INFO_LABELS: Record<string, string> = {
  empNo: "工号",
  name: "姓名",
  gender: "性别",
  age: "年龄",
  edu: "学历",
  joinDate: "入职日期",
  dept: "所属部门",
  post: "岗位",
  category: "岗位类别",
  workLoc: "工作地",
  livingStatus: "居住状况",
  hasFamily: "是否与家人异地",
};

export const DEFAULT_EMPLOYEE_INFO_PLACEHOLDERS: Record<string, string> = {
  empNo: "例如 CSCEC-3B-20260901",
  name: "请输入真实姓名",
  gender: "请输入性别",
  age: "请输入年龄或年龄段",
  edu: "请输入学历",
  dept: "例如 人力资源部 / 产品研发部",
  post: "例如 产品经理 / 行政专员",
  category: "请输入岗位类别",
  workLoc: "请输入工作地",
  livingStatus: "请输入居住状况",
  hasFamily: "请输入是否与家人异地",
};

export const EMPTY_EMPLOYEE_INFO_FORM = {
  empNo: "",
  name: "",
  gender: "",
  age: "",
  edu: "",
  dept: "",
  post: "",
  category: "",
  workLoc: "",
  joinDate: "",
  livingStatus: "",
  hasFamily: "",
};

/** 是否已启用后台逐字段分析项/必填配置（区别于历史未保存新版配置的企业）。 */
export function hasExplicitEmployeeInfoConfigs(
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): fieldConfigs is EmployeeInfoFieldConfigMap {
  return Boolean(
    fieldConfigs && typeof fieldConfigs === "object" && !Array.isArray(fieldConfigs),
  );
}

/** 该字段是否勾选为分析项（在 EAP 中显示为下拉框）。 */
export function isEmployeeInfoFieldAnalysis(
  fieldId: string,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): boolean {
  const cfg = fieldConfigs?.[fieldId];
  return Boolean(cfg?.analysis && Array.isArray(cfg.options) && cfg.options.length > 0);
}

/** 分析项在定制化 EAP 中显示的自定义下拉选项。 */
export function employeeInfoFieldOptions(
  fieldId: string,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): string[] {
  const cfg = fieldConfigs?.[fieldId];
  if (!cfg?.analysis || !Array.isArray(cfg.options)) return [];
  return cfg.options.filter((item) => typeof item === "string" && item.trim() !== "");
}

export function requiredEmployeeInfoFields(
  visibleFields?: string[] | null,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): string[] {
  const shown =
    Array.isArray(visibleFields) && visibleFields.length > 0
      ? visibleFields.map(String)
      : Object.keys(DEFAULT_EMPLOYEE_INFO_LABELS);
  if (hasExplicitEmployeeInfoConfigs(fieldConfigs)) {
    return shown.filter((id) => Boolean(fieldConfigs[id]?.required));
  }
  const shownSet = new Set(shown);
  return DEFAULT_EMPLOYEE_INFO_REQUIRED.filter((id) => shownSet.has(id));
}

export function isEmployeeInfoFieldValueValid(
  form: Record<string, unknown> | null | undefined,
  fieldId: string,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): boolean {
  if (!form || typeof form !== "object") return false;
  const raw = form[fieldId];
  const trimmed = raw == null ? "" : String(raw).trim();
  if (!trimmed) return false;
  if (isEmployeeInfoFieldAnalysis(fieldId, fieldConfigs)) {
    const options = employeeInfoFieldOptions(fieldId, fieldConfigs);
    if (options.length > 0 && !options.includes(trimmed)) {
      return false;
    }
  }
  return true;
}

/** 必填项是否全部填写完整（用于表单提交/进入答题页门禁）。 */
export function areRequiredEmployeeInfoFieldsComplete(
  form: Record<string, unknown> | null | undefined,
  visibleFields?: string[] | null,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): boolean {
  const required = requiredEmployeeInfoFields(visibleFields, fieldConfigs);
  if (required.length === 0) return true;
  if (!form || typeof form !== "object") return false;
  return required.every((key) => isEmployeeInfoFieldValueValid(form, key, fieldConfigs));
}

/** 缺失的必填字段清单（含 ID 与中文标签），便于页面直接提示。 */
export function missingRequiredEmployeeInfoFields(
  form: Record<string, unknown> | null | undefined,
  visibleFields?: string[] | null,
  customFields?: Array<{ id: string; label: string }> | null,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): Array<{ id: string; label: string }> {
  const customLabelMap = new Map(
    (Array.isArray(customFields) ? customFields : []).map((field) => [field.id, field.label]),
  );
  return requiredEmployeeInfoFields(visibleFields, fieldConfigs)
    .filter((id) => !isEmployeeInfoFieldValueValid(form, id, fieldConfigs))
    .map((id) => ({
      id,
      label: customLabelMap.get(id) || DEFAULT_EMPLOYEE_INFO_LABELS[id] || id,
    }));
}

/**
 * 是否已完成首次基本信息填写（用于再次进入时自动跳过基本信息页）：
 * - 有必填项时：全部必填项均填写有效；
 * - 无必填项时：至少填写了一项可见字段才自动跳过，避免首次未读知情同意书就被跳过。
 */
export function isEmployeeInfoComplete(
  form: Record<string, unknown> | null | undefined,
  visibleFields?: string[] | null,
  fieldConfigs?: EmployeeInfoFieldConfigMap | null,
): boolean {
  if (!form || typeof form !== "object") return false;
  const required = requiredEmployeeInfoFields(visibleFields, fieldConfigs);
  if (required.length > 0) {
    return required.every((key) => isEmployeeInfoFieldValueValid(form, key, fieldConfigs));
  }
  const shown =
    Array.isArray(visibleFields) && visibleFields.length > 0
      ? visibleFields.map(String)
      : Object.keys(DEFAULT_EMPLOYEE_INFO_LABELS);
  return shown.some((key) => {
    const value = form[key];
    return value != null && String(value).trim() !== "";
  });
}
