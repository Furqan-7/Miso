"use client";

import { COMPANY_SIZES, COUNTRY_LIST, countryName, EMPLOYMENT_TYPES, TARGET_ROLES, WORK_MODES, type CompanySize, type EmploymentType, type Preferences, type TargetRole, type WorkMode } from "shared";
import type { ReactNode } from "react";
import type { Profile } from "@/app/types/api";
import { Chips, Input, Select, SwitchField, TagInput } from "../common";
import { Label } from "../ui/label";

const ROLE_LABELS: Record<TargetRole, string> = { sde: "SDE", frontend: "Frontend", backend: "Backend", fullstack: "Full-stack", ai_engineer: "AI engineer", ml_engineer: "ML engineer", data_engineer: "Data engineer", devops: "DevOps", mobile: "Mobile", designer: "Designer", product: "Product" };
const MODE_LABELS: Record<WorkMode, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };
const ET_LABELS: Record<EmploymentType, string> = { internship: "Internship", full_time: "Full-time", freelance: "Freelance", contract: "Contract" };
const SIZE_LABELS: Record<CompanySize, string> = { startup: "Startup", scaleup: "Scale-up", mnc: "MNC / Big tech" };
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AUD", "CAD", "SGD", "AED"];

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-2">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-[11px] text-subtle-foreground">{hint}</p>}
    </div>
  );
}

interface Props {
  profile: Profile;
  onChange: (p: Profile) => void;
}

/** Experience and the kind of role: what the match score is built on. */
export function RoleFields({ profile: p, onChange }: Props) {
  return (
    <>
      <Field label="Experience">
        <Chips options={["fresher", "experienced"] as const} value={[p.experienceLevel]} onChange={(v) => v.length && onChange({ ...p, experienceLevel: v[v.length - 1] })} labels={{ fresher: "Fresher / student", experienced: "Experienced" }} />
      </Field>
      {p.experienceLevel === "experienced" && <Input label="Years of experience" type="number" min={0} max={50} step={0.5} value={p.yearsExperience} onChange={(e) => onChange({ ...p, yearsExperience: Math.min(50, Math.max(0, Number(e.target.value) || 0)) })} />}
      <Field label="Roles you want">
        <Chips options={TARGET_ROLES} value={p.targetRoles as TargetRole[]} onChange={(targetRoles) => onChange({ ...p, targetRoles })} labels={ROLE_LABELS} />
      </Field>
      <Field label="Type of work">
        <Chips options={EMPLOYMENT_TYPES} value={p.preferences.employmentTypes} onChange={(employmentTypes) => onChange({ ...p, preferences: { ...p.preferences, employmentTypes } })} labels={ET_LABELS} />
      </Field>
    </>
  );
}

/** Where they can work, what it should pay, and the companies they like. */
export function PlaceFields({ profile: p, onChange }: Props) {
  const prefs = p.preferences;
  const set = (change: Partial<Preferences>) => onChange({ ...p, preferences: { ...prefs, ...change } });
  const comp = { currency: "INR", period: "month" as const, ...prefs.expectedComp };
  const countries = prefs.workCountries ?? [];
  return (
    <>
      <Field label="Work mode">
        <Chips options={WORK_MODES} value={prefs.workModes} onChange={(workModes) => set({ workModes })} labels={MODE_LABELS} />
      </Field>
      <Field label="Cities">
        <TagInput value={prefs.cities} onChange={(cities) => set({ cities })} placeholder="Bangalore, Pune, Berlin…" />
      </Field>
      <Field label="Countries where you can work" hint={countries.length ? "Jobs that aren't open to people there are left out of your feed." : "Where you're a citizen or already have a permit. Left empty, we go by your cities."}>
        {countries.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {countries.map((c) => (
              <span key={c} className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-xs text-secondary-foreground">
                {countryName(c)}
                <button type="button" aria-label={`Remove ${countryName(c)}`} className="text-subtle-foreground hover:text-destructive" onClick={() => set({ workCountries: countries.filter((x) => x !== c) })}>
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <Select aria-label="Add a country" value="" onChange={(e) => e.target.value && set({ workCountries: [...countries, e.target.value] })}>
          <option value="">Add a country…</option>
          {COUNTRY_LIST.filter((c) => !countries.includes(c.code)).map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </Select>
      </Field>
      <SwitchField label="I'd move abroad for a job" description="Office jobs in other countries stay in your feed, unless they say they don't sponsor visas." checked={prefs.relocate ?? false} onChange={(relocate) => set({ relocate })} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Input label={prefs.employmentTypes.includes("internship") ? "Lowest stipend" : "Lowest pay"} type="number" min={0} placeholder="No minimum" value={comp.min ?? ""} onChange={(e) => set({ expectedComp: { ...comp, min: e.target.value ? Math.max(0, Number(e.target.value)) : undefined } })} />
        <Select label="Currency" value={comp.currency} onChange={(e) => set({ expectedComp: { ...comp, currency: e.target.value } })}>
          {[...new Set([...CURRENCIES, comp.currency])].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </Select>
        <Select label="Per" value={comp.period} onChange={(e) => set({ expectedComp: { ...comp, period: e.target.value as "month" | "year" } })}>
          <option value="month">Month</option>
          <option value="year">Year</option>
        </Select>
      </div>
      <Field label="Company size">
        <Chips options={COMPANY_SIZES} value={prefs.companySizes} onChange={(companySizes) => set({ companySizes })} labels={SIZE_LABELS} />
      </Field>
      <Field label="Industries">
        <TagInput value={prefs.industries} onChange={(industries) => set({ industries })} placeholder="fintech, AI, devtools…" />
      </Field>
    </>
  );
}
