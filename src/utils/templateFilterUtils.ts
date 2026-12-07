import type { OrgTier } from './rbac';

export type TemplateUserLevel = 'ADMIN' | 'PC' | 'PAC' | 'PK' | 'PR' | 'READONLY';
export type TemplateOrgChoice = 'IPNU' | 'IPPNU' | 'BERSAMA';
export type TemplateCategoryFilter =
  | 'Semua'
  | 'Favorite'
  | 'Rapat'
  | 'Internal'
  | 'Eksternal'
  | 'NU_Banom'
  | 'Kepanitiaan'
  | 'Dokumen';
export type TemplateTierFilter = 'ALL' | OrgTier;

export interface FilterableLetterTemplate {
  id: string;
  name: string;
  type: string;
  organisasi: TemplateOrgChoice;
  isUniversalOrg?: boolean;
  category: 'Internal' | 'Eksternal' | 'NU_Banom' | 'Kepanitiaan' | 'Dokumen' | 'SK' | 'Mandat';
  indeks: string;
  subject?: string;
  requiresSKAuthority?: boolean;
  tingkat?: OrgTier;
  tingkatWewenang?: OrgTier[];
  isRapat?: boolean;
}

export function getEffectiveAllowedTiers(
  template: Pick<FilterableLetterTemplate, 'tingkatWewenang' | 'tingkat' | 'requiresSKAuthority'>
): OrgTier[] | null {
  if (template.requiresSKAuthority) {
    return ['PC'];
  }
  if (template.tingkatWewenang && template.tingkatWewenang.length > 0) {
    return template.tingkatWewenang;
  }
  if (template.tingkat) {
    return [template.tingkat];
  }
  return null;
}

export function isTemplateAuthorizedForRole(
  template: Pick<FilterableLetterTemplate, 'tingkatWewenang' | 'tingkat' | 'requiresSKAuthority'> | null | undefined,
  userLevel: TemplateUserLevel,
  allowedPresets: OrgTier[]
): boolean {
  if (!template) return true;
  if (userLevel === 'ADMIN') return true;
  if (userLevel === 'READONLY' || allowedPresets.length === 0) return false;

  if (template.requiresSKAuthority && userLevel !== 'PC') {
    return false;
  }

  const effectiveTiers = getEffectiveAllowedTiers(template);
  if (effectiveTiers && effectiveTiers.length > 0) {
    return effectiveTiers.some((tier) => allowedPresets.includes(tier));
  }

  return true;
}

export function isTemplateAllowedForTier(
  template: Pick<FilterableLetterTemplate, 'tingkatWewenang' | 'tingkat' | 'requiresSKAuthority'> | null | undefined,
  activeTier: OrgTier
): boolean {
  if (!template) return true;
  if (template.requiresSKAuthority && activeTier !== 'PC') {
    return false;
  }
  const effectiveTiers = getEffectiveAllowedTiers(template);
  if (effectiveTiers && effectiveTiers.length > 0) {
    return effectiveTiers.includes(activeTier);
  }
  return true;
}

export interface FilterTemplatesParams<T extends FilterableLetterTemplate> {
  templates: T[];
  searchTerm: string;
  selectedOrgChoice: TemplateOrgChoice;
  categoryFilter: TemplateCategoryFilter;
  tierFilter: TemplateTierFilter;
  activeKodeTingkat: OrgTier;
  userLevel: TemplateUserLevel;
  allowedPresets: OrgTier[];
  strictHierarchyMode: boolean;
  isFavoriteFn?: (templateId: string) => boolean;
}

export function filterLetterTemplates<T extends FilterableLetterTemplate>(
  params: FilterTemplatesParams<T>
): T[] {
  const {
    templates,
    searchTerm,
    selectedOrgChoice,
    categoryFilter,
    tierFilter,
    activeKodeTingkat,
    userLevel,
    allowedPresets,
    strictHierarchyMode,
    isFavoriteFn,
  } = params;

  const normalizedSearch = searchTerm.trim().toLowerCase();

  return templates.filter((t) => {
    const matchSearch =
      !normalizedSearch ||
      t.name.toLowerCase().includes(normalizedSearch) ||
      t.type.toLowerCase().includes(normalizedSearch) ||
      Boolean(t.subject && t.subject.toLowerCase().includes(normalizedSearch));

    if (!matchSearch) return false;

    const authorizedForRole = isTemplateAuthorizedForRole(t, userLevel, allowedPresets);
    if (strictHierarchyMode && !authorizedForRole && userLevel !== 'READONLY') {
      return false;
    }

    if (categoryFilter === 'Favorite') {
      return isFavoriteFn ? isFavoriteFn(t.id) : false;
    }

    const matchOrg =
      Boolean(t.isUniversalOrg) || t.organisasi === selectedOrgChoice || t.organisasi === 'BERSAMA';
    if (!matchOrg) return false;

    const matchCategory =
      categoryFilter === 'Semua'
        ? true
        : categoryFilter === 'Rapat'
        ? Boolean(t.isRapat)
        : categoryFilter === 'Internal'
        ? t.category === 'Internal' || t.category === 'SK' || t.category === 'Mandat'
        : categoryFilter === 'Eksternal'
        ? t.category === 'Eksternal'
        : categoryFilter === 'NU_Banom'
        ? t.category === 'NU_Banom'
        : categoryFilter === 'Kepanitiaan'
        ? t.category === 'Kepanitiaan'
        : t.category === 'Dokumen';
    if (!matchCategory) return false;

    if (tierFilter !== 'ALL') {
      if (!isTemplateAllowedForTier(t, tierFilter)) return false;
    } else if (strictHierarchyMode && userLevel !== 'ADMIN' && userLevel !== 'READONLY') {
      // When non-admin is on ALL, still align to their active leadership tier so PK doesn't mix with PR-only drafts
      if (!isTemplateAllowedForTier(t, activeKodeTingkat)) return false;
    }

    return true;
  });
}

export function pickBestDefaultTemplate<T extends FilterableLetterTemplate>(
  templates: T[],
  options: {
    userLevel: TemplateUserLevel;
    allowedPresets: OrgTier[];
    activeKodeTingkat: OrgTier;
    selectedOrgChoice: TemplateOrgChoice;
  }
): T | null {
  if (templates.length === 0) return null;

  const authorized = templates.filter(
    (t) =>
      isTemplateAuthorizedForRole(t, options.userLevel, options.allowedPresets) &&
      isTemplateAllowedForTier(t, options.activeKodeTingkat)
  );

  const pool =
    authorized.length > 0
      ? authorized
      : templates.filter((t) => isTemplateAllowedForTier(t, options.activeKodeTingkat));

  if (pool.length === 0) return templates[0];

  const orgMatched = pool.find(
    (t) => Boolean(t.isUniversalOrg) || t.organisasi === options.selectedOrgChoice || t.organisasi === 'BERSAMA'
  );
  return orgMatched || pool[0];
}
