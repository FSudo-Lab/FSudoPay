export const PASSWORD_RULES = [
  { id: "length", label: "At least 8 characters", test: (value: string) => value.length >= 8 },
  { id: "upper", label: "At least 1 capital letter", test: (value: string) => /[A-Z]/.test(value) },
  { id: "lower", label: "Must not be all capital letters", test: (value: string) => /[a-z]/.test(value) },
  { id: "number", label: "At least 1 number", test: (value: string) => /\d/.test(value) },
  { id: "special", label: "At least 1 special character", test: (value: string) => /[^A-Za-z0-9]/.test(value) },
] as const;

export function passwordIssues(value: string): string[] {
  return PASSWORD_RULES.filter((rule) => !rule.test(value)).map((rule) => rule.label);
}

export function passwordOk(value: string): boolean {
  return passwordIssues(value).length === 0;
}
