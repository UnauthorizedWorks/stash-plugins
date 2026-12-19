export const genderLabels: Record<string, string> = {
  FEMALE: 'Female',
  MALE: 'Male',
  NON_BINARY: 'Non-binary',
  INTERSEX: 'Intersex',
  TRANSGENDER_FEMALE: 'Transgender female',
  TRANSGENDER_MALE: 'Transgender male',
  UNSET: 'Not set',
};
// Expose simple imported Stash gender filters for editing. Leave compound searches intact.
export function editableGenderFilters(filters: any) {
  const native = filters.base?.gender;
  if (!native || filters.genders || filters.base.OR || filters.base.NOT) return filters;
  let values: string[];
  if (native.modifier === 'IS_NULL') values = ['UNSET'];
  else if (['INCLUDES', 'EQUALS'].includes(native.modifier))
    values = native.value_list?.length ? native.value_list : [native.value];
  else return filters;
  if (
    !Array.isArray(values) ||
    !values.length ||
    !values.every((v: string) => typeof v === 'string' && Object.hasOwn(genderLabels, v))
  )
    return filters;
  const { gender, ...base } = filters.base;
  return { ...filters, base, genders: values };
}

export function toggleGender(filters: any, value: string) {
  const { genders = [], ...rest } = filters;
  if (!value) return rest;
  // Keep the saved query signature independent of the order the buttons were clicked.
  const next = new Set(genders);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next.size ? { ...rest, genders: Object.keys(genderLabels).filter((g) => next.has(g)) } : rest;
}
