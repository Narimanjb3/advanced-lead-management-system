import assert from "node:assert/strict";
import test from "node:test";
import { filterOrganizationMembers, type OrganizationMemberRecord } from "./organization-chart";

const members: OrganizationMemberRecord[] = [
  { id: "ceo", name: "مدیرعامل", role: "ceo", status: "active", managerId: null, teamId: null, teamName: null, unitName: "مدیریت" },
  { id: "west", name: "مدیر فروش غرب", role: "sales_manager", status: "active", managerId: "ceo", teamId: "west-team", teamName: "تیم غرب", unitName: "فروش" },
  { id: "rep", name: "کارشناس یک", role: "sales_rep", status: "active", managerId: "west", teamId: "west-team", teamName: "تیم غرب", unitName: "فروش" },
  { id: "east", name: "مدیر فروش شرق", role: "sales_manager", status: "inactive", managerId: "ceo", teamId: "east-team", teamName: "تیم شرق", unitName: "فروش" },
];
const formatRole = (role: string) => role;
const defaults = { query: "", teamId: "", role: "", status: "all" as const };

test("team and role filters retain the full manager path for a matching member", () => {
  const result = filterOrganizationMembers(members, { ...defaults, teamId: "west-team", role: "sales_rep" }, formatRole);
  assert.deepEqual(result.matched.map((row) => row.id), ["rep"]);
  assert.deepEqual(result.visible.map((row) => row.id), ["ceo", "west", "rep"]);
});

test("search can find a member by their manager and keeps the matching hierarchy", () => {
  const result = filterOrganizationMembers(members, { ...defaults, query: "مدیر فروش شرق", status: "inactive" }, formatRole);
  assert.deepEqual(result.matched.map((row) => row.id), ["east"]);
  assert.deepEqual(result.visible.map((row) => row.id), ["ceo", "east"]);
});

test("unassigned team filter and empty results are handled without orphan nodes", () => {
  const unassigned = filterOrganizationMembers(members, { ...defaults, teamId: "__unassigned" }, formatRole);
  assert.deepEqual(unassigned.matched.map((row) => row.id), ["ceo"]);
  assert.deepEqual(unassigned.visible.map((row) => row.id), ["ceo"]);
  const empty = filterOrganizationMembers(members, { ...defaults, role: "missing" }, formatRole);
  assert.deepEqual(empty.matched, []);
  assert.deepEqual(empty.visible, []);
});
