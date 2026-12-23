export type OrganizationMemberRecord = {
  id: string;
  name: string;
  role: string;
  status: string | null;
  managerId: string | null;
  teamId: string | null;
  teamName: string | null;
  unitName: string | null;
};

export type OrganizationChartFilters = {
  query: string;
  teamId: string;
  role: string;
  status: "all" | "active" | "inactive";
};

export function filterOrganizationMembers(
  rows: OrganizationMemberRecord[],
  filters: OrganizationChartFilters,
  formatRole: (role: string) => string,
): { matched: OrganizationMemberRecord[]; visible: OrganizationMemberRecord[] } {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const needle = filters.query.trim().toLocaleLowerCase();
  const matched = rows.filter((row) => {
    if (filters.teamId === "__unassigned" ? !!row.teamId : filters.teamId && row.teamId !== filters.teamId) return false;
    if (filters.role && row.role !== filters.role) return false;
    if (filters.status === "active" && row.status !== "active") return false;
    if (filters.status === "inactive" && row.status === "active") return false;
    if (!needle) return true;
    const managerName = row.managerId ? byId.get(row.managerId)?.name : "";
    return [row.name, row.teamName, row.unitName, formatRole(row.role), managerName]
      .some((value) => value?.toLocaleLowerCase().includes(needle));
  });

  const visibleIds = new Set<string>();
  for (const row of matched) {
    let current: OrganizationMemberRecord | undefined = row;
    const path = new Set<string>();
    while (current && !path.has(current.id)) {
      visibleIds.add(current.id);
      path.add(current.id);
      current = current.managerId ? byId.get(current.managerId) : undefined;
    }
  }
  return { matched, visible: rows.filter((row) => visibleIds.has(row.id)) };
}
