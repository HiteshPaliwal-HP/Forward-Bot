---
status: done
baseline_commit: 4e053aa6b3fdbf0386a6b4f5f55d7f76139db182
---

# Story 8.1: Clone Forward Rule — UI Prefill on Forward Create Screen

Status: done

## Story

As a **Channel Operator**,
I want to optionally copy an existing forwarding rule's settings when creating a new one,
so that I can quickly spin up similar rules without re-entering every field from scratch.

---

## Acceptance Criteria

### AC-1 — "Copy from existing forward" Checkbox on Create Form

- **Given** the operator navigates to `/forwards/new` (the Forward Create screen, `ForwardEdit.tsx` in `isNewRule` mode).
- **When** the page renders.
- **Then** a labelled checkbox **"Copy from existing forward"** appears directly below the page title ("Create Forward") and above the first `CollapsiblePanel`.
- **And** the checkbox is **unchecked by default**.
- **And** no dropdown or prefill logic is active until the checkbox is checked.

---

### AC-2 — Dropdown Appears When Checkbox Is Checked

- **Given** the operator checks the "Copy from existing forward" checkbox.
- **When** the checkbox transitions to checked.
- **Then** a searchable dropdown immediately appears (inline, below the checkbox) listing every existing forwarding rule.
- **And** each option in the dropdown is labelled as **`<source_display_name> → <destination_channel>`** (e.g., `My Channel → @dest_chan`).
- **And** the dropdown is sorted alphabetically by label.
- **And** if the rules list is still loading, the dropdown renders in a disabled + skeleton state with a loading indicator.
- **And** if the rules list fetch fails, a destructive toast appears: `"Failed to load existing forwards — cannot prefill."` and the checkbox reverts to unchecked.

---

### AC-3 — Selecting a Rule Prefills the Form

- **Given** the dropdown is visible and the operator selects a rule from it.
- **When** the selection is made.
- **Then** the following form fields are overwritten with the copied rule's values:
  - **Panel 1 — Basic Config:** `source_id`, `destination_channel`, `media_type_filter`, `is_active` (always forced to `false` for the new rule).
  - **Panel 2 — Time Window:** `time_window` (full object or null).
  - **Panel 3 — Sampling:** `sampling.n`.
  - **Panel 4 — Keyword Filters:** `keyword_match_mode`, `block_keywords`, `allow_keywords`.
  - **Panel 5 — Content Transforms:** `remove_links`, `remove_hashtags`, `remove_mentions`, `forward_media`, `media_replacement` (full object), `auto_replace_source_refs` (full object).
  - **Panel 6 — Attribution:** `attribution` (full object).
  - **Panel 7 — Replacement Rules:** An in-memory list of the copied rule's replacement rules is loaded (read from `GET /api/v1/rules/{copiedId}/replacement-rules`) and shown as a **preview table** (non-editable) with the note: *"These replacement rules will be copied when you save."*
- **And** `is_active` is always set to `false` regardless of the source rule's value (new rules start inactive).
- **And** the prefill is a **UI-only** operation — no network write occurs at prefill time.
- **And** a dismissible info banner appears above the panels: *"Prefilled from: `<source_display_name> → <destination_channel>`. Modify as needed before saving."*

---

### AC-4 — Replacement Rules Are Duplicated on Save

- **Given** the operator has prefilled from an existing rule (AC-3) and the in-memory replacement rules preview is populated.
- **When** the operator clicks Save and the `POST /api/v1/rules` call succeeds (HTTP 201, returning the new rule's `id`).
- **Then** for each replacement rule in the in-memory copied list, `POST /api/v1/rules/{newRuleId}/replacement-rules` is called sequentially with the payload `{ search_text, replacement_text, match_mode, is_active }`.
- **And** the operator is redirected to `/forwards` only **after** all replacement rule copies complete (or immediately if there are none).
- **And** if any replacement rule POST fails, a persistent destructive toast appears listing the failed `search_text` values and the redirect still occurs (partial success is acceptable).

---

### AC-5 — Clearing / Unchecking Resets the Form

- **Given** the operator has selected a rule and the form is prefilled.
- **When** the operator unchecks the "Copy from existing forward" checkbox (or clears the dropdown selection).
- **Then** the form resets to `DEFAULT_RULE` values (the same empty defaults used when no copy is active).
- **And** the prefill info banner disappears.
- **And** the replacement rules preview table disappears.

---

### AC-6 — No Effect on Edit Mode

- **Given** the operator navigates to `/forwards/:id/edit` (edit mode).
- **When** the page renders.
- **Then** the "Copy from existing forward" checkbox is **not rendered** — this feature is create-only.

---

### AC-7 — Build Passes

- **Given** all changes are implemented.
- **When** `npm run build` is executed in `web/`.
- **Then** the build completes with zero TypeScript errors.

---

## Tasks / Subtasks

- [x] **1. Add `copyFromRuleId` state and checkbox UI in `ForwardEdit.tsx`** (AC-1, AC-6)
  - [x] Only render the checkbox when `isNewRule === true`
  - [x] Manage `isCopyChecked: boolean` local state (default `false`)
  - [x] Manage `copyFromRuleId: string | null` local state (default `null`)

- [x] **2. Fetch the full rules list when checkbox is checked** (AC-2)
  - [x] Use `useQuery` with `[...queryKeys.rules.list(), "all", 200]` and `rulesApi.fetchRules({ page_size: 200 })`, enabled only when `isNewRule && isCopyChecked`
  - [x] Map results to `SearchableSelectOption[]` with label `<source_display_name> → <destination_channel>` (resolve `source_display_name` from already-loaded `sourcesData`)
  - [x] Sort options alphabetically by label
  - [x] Show disabled skeleton + spinner state while loading; revert `isCopyChecked` to `false` + show destructive toast via `useEffect` on error

- [x] **3. Fetch copied rule's replacement rules** (AC-3)
  - [x] When `copyFromRuleId` is non-null, call `rulesApi.fetchReplacementRules(copyFromRuleId)` via `useQuery` with `queryKeys.rules.replacements(copyFromRuleId)`
  - [x] Store `data?.items ?? []` in `copiedReplacements: ReplacementRule[]` state (and clear when `copyFromRuleId` is null or changes)

- [x] **4. Apply prefill to form state on selection** (AC-3)
  - [x] When `copyFromRuleId` changes, resolve the selected `ForwardingRule` (from `forwardsData.items` or `rulesApi.fetchRule(copyFromRuleId)`) and map all fields into `setFormData`
  - [x] Force `is_active: false`
  - [x] Show dismissible info banner with the source label

- [x] **5. Render prefill info banner** (AC-3)
  - [x] A styled `<div>` using semantic theme tokens (`bg-primary/5 border border-primary/30 text-foreground`) below the copy checkbox row
  - [x] Dismissible (`X` button calls `resetCopyState()`)

- [x] **6. Render replacement rules preview table and update panel summary** (AC-3)
  - [x] Inside Panel 7 (Replacement Rules section), when `copiedReplacements.length > 0` and `isNewRule`, render a read-only table: columns `search_text`, `replacement_text`, `match_mode`, `is_active`
  - [x] Show note: *"These replacement rules will be copied when you save."*
  - [x] Keep the existing "Save the forwarding rule first to configure text replacement rules." message below the preview table as supplementary info
  - [x] Update `getPanelSummary("replacements")` to display `${copiedReplacements.length} rule(s) to copy` when `isNewRule && copiedReplacements.length > 0`

- [x] **7. POST replacement rules after save** (AC-4)
  - [x] In `createRuleMutation.onSuccess(createdRule)` (after HTTP 201), sequentially POST each item in `copiedReplacements` to `rulesApi.createReplacementRule(createdRule.id, { search_text, replacement_text, match_mode, is_active })`
  - [x] Track `isCopyingReplacements` state and include it in the `Save Rule` button's `disabled` / spinner condition (and guard against saving while `isCopiedReplacementsLoading` is true)
  - [x] Navigate to `/forwards` only after all copies complete
  - [x] On any failure, show a persistent destructive toast (`toast.error(..., { duration: Infinity })`) listing the failed `search_text` values, then still navigate to `/forwards`

- [x] **8. Reset on uncheck / clear** (AC-5)
  - [x] On uncheck or banner dismiss: set `isCopyChecked = false`, `copyFromRuleId = null`, `copiedReplacements = []`, and `setFormData(DEFAULT_RULE)`

- [x] **9. Verify Build** (AC-7)
  - [x] Run `npm run build` in `web/` — zero TypeScript errors

### Review Findings

- [x] [Review][Patch] Sticky `isForwardsError` blocks retrying after `fetchRules` fails [web/src/pages/ForwardEdit.tsx:158-170]
- [x] [Review][Patch] Background refetch of `forwardsData` silently overwrites unsaved form edits [web/src/pages/ForwardEdit.tsx:188-220]
- [x] [Review][Patch] `Ctrl+Enter` / `Cmd+Enter` can trigger duplicate rule creation while mutation is pending [web/src/pages/ForwardEdit.tsx:394-420]
- [x] [Review][Patch] Unsaved form edits wiped when `fetchRules` fails [web/src/pages/ForwardEdit.tsx:165-170]
- [x] [Review][Patch] Clearing `SearchableSelect` omits `setApiErrors({})` [web/src/pages/ForwardEdit.tsx:644-648]
- [x] [Review][Patch] Missing error-recovery test when fetching existing forwards fails [web/src/pages/ForwardEdit.test.tsx:136-287]
- [x] [Review][Patch] Missing verification of save guard while replacement rules are loading [web/src/pages/ForwardEdit.test.tsx:194-287]
- [x] [Review][Patch] Clearing prefill does not verify that `formData` resets to `DEFAULT_RULE` [web/src/pages/ForwardEdit.test.tsx:185-208]
- [x] [Review][Patch] Missing test for creating a rule when `copiedReplacements` is empty [web/src/pages/ForwardEdit.test.tsx:162-287]

#### Rejected
- **Failed replacement-rules fetch silently allows saving without replacements** (`low`): `toast.error` already alerts the operator and Panel 7 shows no replacement rules; rare failure after `fetchRules` succeeded and blocking Save or adding retry UI adds extra branches.
- **Silent truncation at 200 rules and missing empty state** (`low`): `page_size: 200` matches Task 2; single-operator bot is unlikely to exceed 200 forwarding rules in everyday use and pagination/warnings add UI complexity.
- **Stale 60-second cache on copy queries** (`false`): `createRuleMutation` and `updateRuleMutation` already invalidate `queryKeys.rules.list()`, which prefix-matches `[...queryKeys.rules.list(), "all", 200]`, and `staleTime: 60_000` matches Dev Notes.
- **Missing Panel 7 loading state while fetching copied replacements** (`low`): transient local API fetch while Panel 7 is collapsed by default; adding a loading skeleton inside Panel 7 adds UI branches.
- **Missing cache invalidation for `queryKeys.rules.replacements(createdRule.id)` on save** (`false`): `createdRule.id` is newly created so no cached entry exists for its replacements yet.
- **No way to exclude copied replacements before saving or retry partial failures** (`false`): contradicts AC-3 (non-editable preview table) and AC-4 (persistent error toast + redirect on partial failure).
- **Navigating away while replacement rules are sequentially copying redirects back to `/forwards`** (`low`): unlikely in everyday use since sequential local API calls complete rapidly; adding `isMountedRef` + cleanup adds ref/lifecycle complexity.

---

## Dev Notes

### File To Modify

**Single file change:** `web/src/pages/ForwardEdit.tsx`

No new files, no backend changes, no API schema changes.

### Where to Insert the Checkbox UI

The checkbox + dropdown live between the page header and `<div className="flex flex-col gap-3.5 mt-1">` that wraps the `CollapsiblePanel`s. Because `SearchableSelect` has `disabled` and `placeholder` props but no built-in skeleton mode, render a pulsing skeleton placeholder with `<Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />` while `isForwardsLoading` is true:

```tsx
{/* -- Copy-from checkbox (create mode only) -- */}
{isNewRule && (
  <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-3">
    <label className="flex items-center gap-2 cursor-pointer select-none text-sm font-medium">
      <input
        type="checkbox"
        checked={isCopyChecked}
        onChange={e => {
          if (e.target.checked) {
            setIsCopyChecked(true);
          } else {
            resetCopyState();
          }
        }}
        className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
      />
      Copy from existing forward
    </label>

    {isCopyChecked && (
      isForwardsLoading ? (
        <div className="h-10 w-full rounded-md border border-border bg-muted animate-pulse flex items-center gap-2 px-3 text-xs text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
          <span>Loading existing forwards…</span>
        </div>
      ) : (
        <SearchableSelect
          options={forwardOptions}
          value={copyFromRuleId ?? ""}
          onChange={val => setCopyFromRuleId(val || null)}
          placeholder="Select a forward to copy…"
          searchPlaceholder="Type to filter forwards..."
        />
      )
    )}
  </div>
)}
```

Handle `isForwardsError` in a `useEffect`:

```ts
useEffect(() => {
  if (isForwardsError && isCopyChecked) {
    toast.error("Failed to load existing forwards — cannot prefill.");
    resetCopyState();
  }
}, [isForwardsError, isCopyChecked]);
```

### How to Fetch & Prefill the Rule to Copy

`rulesApi.fetchRules({ page_size: 200 })` returns `RulesListResponse` (`{ items: ForwardingRule[], ... }`), which already contains full `ForwardingRule` objects. Use a distinct query key under `queryKeys.rules.list()` so it does not collide with `ForwardsList.tsx` (`[...queryKeys.rules.list(), page, pageSize]`):

```ts
const { data: forwardsData, isLoading: isForwardsLoading, isError: isForwardsError } = useQuery({
  queryKey: [...queryKeys.rules.list(), "all", 200],
  queryFn: () => rulesApi.fetchRules({ page_size: 200 }),
  enabled: isNewRule && isCopyChecked,
  staleTime: 60_000,
});
```

When `copyFromRuleId` is selected, look up `forwardsData?.items.find(r => r.id === copyFromRuleId)` (or fetch via `rulesApi.fetchRule(copyFromRuleId)` if freshness is preferred) and map fields into `setFormData` using the exact field-mapping pattern already used for `ruleData` in `ForwardEdit.tsx`, forcing `is_active: false`:

```ts
useEffect(() => {
  if (!copyFromRule) return;
  setFormData({
    source_id: copyFromRule.source_id,
    destination_channel: copyFromRule.destination_channel,
    is_active: false,
    keyword_match_mode: copyFromRule.keyword_match_mode,
    block_keywords: copyFromRule.block_keywords,
    allow_keywords: copyFromRule.allow_keywords,
    media_type_filter: copyFromRule.media_type_filter,
    remove_links: copyFromRule.remove_links,
    remove_hashtags: copyFromRule.remove_hashtags,
    remove_mentions: copyFromRule.remove_mentions,
    forward_media: copyFromRule.forward_media,
    sampling: copyFromRule.sampling,
    time_window: copyFromRule.time_window,
    attribution: copyFromRule.attribution,
    auto_replace_source_refs: copyFromRule.auto_replace_source_refs,
    media_replacement: copyFromRule.media_replacement,
  });
}, [copyFromRule]);
```

### Fetching & Copying Replacement Rules

`rulesApi.fetchReplacementRules(copyFromRuleId)` returns `{ items: ReplacementRule[] }`. Sync `copiedReplacements` via `useEffect`:

```ts
const { data: copiedReplacementsData, isLoading: isCopiedReplacementsLoading } = useQuery({
  queryKey: queryKeys.rules.replacements(copyFromRuleId ?? ""),
  queryFn: () => rulesApi.fetchReplacementRules(copyFromRuleId!),
  enabled: isNewRule && !!copyFromRuleId,
  staleTime: 60_000,
});

useEffect(() => {
  if (!copyFromRuleId) {
    setCopiedReplacements([]);
    return;
  }
  if (copiedReplacementsData?.items) {
    setCopiedReplacements(copiedReplacementsData.items);
  }
}, [copyFromRuleId, copiedReplacementsData]);
```

In `createRuleMutation.onSuccess(createdRule)` (note: the mutation in `ForwardEdit.tsx` is `createRuleMutation`), sequentially POST each replacement rule before navigating:

```ts
onSuccess: async (createdRule) => {
  if (copiedReplacements.length > 0) {
    setIsCopyingReplacements(true);
    const failed: string[] = [];
    for (const r of copiedReplacements) {
      try {
        await rulesApi.createReplacementRule(createdRule.id, {
          search_text: r.search_text,
          replacement_text: r.replacement_text,
          match_mode: r.match_mode,
          is_active: r.is_active,
        });
      } catch {
        failed.push(r.search_text);
      }
    }
    setIsCopyingReplacements(false);
    if (failed.length > 0) {
      toast.error(`Rule created, but failed to copy replacements: ${failed.join(", ")}`, {
        duration: Infinity,
      });
    } else {
      toast.success("Rule and replacement rules created successfully.");
    }
  } else {
    toast.success("Rule created successfully.");
  }
  queryClient.invalidateQueries({ queryKey: queryKeys.rules.list() });
  navigate("/forwards");
},
```

Include `isCopyingReplacements || isCopiedReplacementsLoading` in the `Save Rule` button's `disabled` prop so the user cannot double-submit or save before replacement rules finish loading.

### Source Display Name Resolution

`sourcesData` (from the already-present sources query in `ForwardEdit.tsx`) provides `items: SourceItem[]`. Build a lookup map once:

```ts
const sourceMap = useMemo(() => {
  const m: Record<string, string> = {};
  for (const s of sourcesData?.items ?? []) m[s.id] = s.display_name;
  return m;
}, [sourcesData]);
```

Build sorted `forwardOptions`:

```ts
const forwardOptions: SearchableSelectOption[] = useMemo(() => {
  if (!forwardsData?.items) return [];
  return forwardsData.items
    .map(rule => ({
      value: rule.id,
      label: `${sourceMap[rule.source_id] ?? rule.source_id} → ${rule.destination_channel}`,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}, [forwardsData, sourceMap]);
```

### Existing API Calls Already Available

| Need | Already in codebase |
|---|---|
| List all rules | `rulesApi.fetchRules({ page_size: 200 })` / `[...queryKeys.rules.list(), "all", 200]` |
| Fetch replacement rules | `rulesApi.fetchReplacementRules(id)` / `queryKeys.rules.replacements(id)` |
| Create replacement rule | `rulesApi.createReplacementRule(ruleId, payload)` |
| Sources list | `sourcesApi.fetchSources({ page_size: 1000 })` / `queryKeys.sources.list()` |

All required imports (`useState`, `useEffect`, `useMemo`, `useQuery`, `rulesApi`, `queryKeys`, `SearchableSelect`, `toast`, `Loader2`, `X`, `Info`, `ReplacementRule`) are already in `ForwardEdit.tsx` (only `type ReplacementRule` needs to be added to the `@/api/rules` type import).

### State Variables & Reset Helper

```ts
const [isCopyChecked, setIsCopyChecked] = useState(false);
const [copyFromRuleId, setCopyFromRuleId] = useState<string | null>(null);
const [copiedReplacements, setCopiedReplacements] = useState<ReplacementRule[]>([]);
const [isCopyingReplacements, setIsCopyingReplacements] = useState(false);

const resetCopyState = () => {
  setIsCopyChecked(false);
  setCopyFromRuleId(null);
  setCopiedReplacements([]);
  setFormData(DEFAULT_RULE);
};
```

Wire `resetCopyState()` to the uncheck handler and to the dismiss (`X`) button on the prefill banner.

### Prefill Banner Style

The app switches themes via `[data-theme="dark"]` in `web/src/styles/tokens.css` rather than Tailwind's `.dark` class. Use semantic theme tokens so light and dark modes both render cleanly:

```tsx
<div className="flex items-center justify-between gap-3 rounded-md border border-primary/30 bg-primary/5 px-3 py-2.5 text-sm text-foreground">
  <div className="flex items-center gap-2">
    <Info className="w-4 h-4 text-primary shrink-0" />
    <span>
      Prefilled from: <strong>{selectedForwardLabel}</strong>. Modify as needed before saving.
    </span>
  </div>
  <button
    type="button"
    onClick={resetCopyState}
    aria-label="Clear prefill"
    className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
  >
    <X className="w-4 h-4" />
  </button>
</div>
```

### Panel 7 Summary & Preview Table

Update `getPanelSummary("replacements")` so collapsed Panel 7 reflects queued copies in create mode:

```ts
case "replacements": {
  if (isNewRule) {
    return copiedReplacements.length > 0
      ? `${copiedReplacements.length} rule(s) to copy`
      : "None";
  }
  const count = replacementsData?.items.length || 0;
  return count > 0 ? `${count} rule(s) configured` : "None";
}
```

### No Backend Changes Required

This feature is purely UI-side:
- No new API endpoints.
- No database writes at prefill time.
- The existing `POST /api/v1/rules` and `POST /api/v1/rules/{id}/replacement-rules` endpoints handle everything needed.

---

## Project Context Reference

- **Project:** Forward Bot
- **Stack:** React + TypeScript + Vite + TanStack Query + React Router + shadcn/ui + Tailwind CSS + sonner toasts
- **Main file:** `web/src/pages/ForwardEdit.tsx` (1467 lines as of story baseline)
- **API types:** `web/src/api/rules.ts` — `ForwardingRule`, `RuleCreatePayload`, `ReplacementRule`, `ReplacementRulePayload`
- **Shared components:** `web/src/components/shared/` — `CollapsiblePanel`, `ActivationBanner`, `Button`; `web/src/components/ui/searchable-select.tsx` — `SearchableSelect`
- **Query keys:** `web/src/lib/queryKeys.ts`
- **Routes:** `web/src/routes/index.tsx` — `/forwards/new` (create) and `/forwards/:id/edit` (edit)
- **Previous stories:** 6-4 implemented the full `ForwardEdit.tsx` with all 7 panels; 7-3 added settings UI — no changes to `ForwardEdit.tsx` in epics 7+.

---

## Review Triage Log

- **Stale `copiedReplacements` when switching copied rules (`ForwardEdit.tsx:228-236`)**: `medium` (`patch`) — `useEffect` only clears `copiedReplacements` when `!copyFromRuleId`; switching from rule A to rule B leaves rule A's replacements visible while rule B is loading.
- **Missing error handling for `copiedReplacementsData` fetch (`ForwardEdit.tsx:221-226`)**: `medium` (`patch`) — `isError` is not destructured from `useQuery` for `fetchReplacementRules`, so fetch failures fail silently and allow saving without replacements.
- **Stale closure in `Cmd/Ctrl+Enter` shortcut (`ForwardEdit.tsx:394-409`)**: `medium` (`patch`) — `keydown` `useEffect` omits `isCopyingReplacements` and `isCopiedReplacementsLoading` from its dependency array, causing `handleSubmit` to read stale guard flags.
- **Silent truncation at 200 rules (`ForwardEdit.tsx:157-162`)**: `low` (rejected) — `page_size: 200` matches Task 2; unlikely to exceed 200 rules in everyday use and adding pagination/warnings adds complexity.
- **Unconditional navigation to `/forwards` on partial replacement-copy failure (`ForwardEdit.tsx:333-340`)**: `false` (rejected) — AC-4 explicitly specifies that the redirect still occurs on partial failure after showing a persistent destructive toast.
- **Stale `apiErrors` not cleared on prefill or reset (`ForwardEdit.tsx:149-154, 198-218`)**: `low` (`patch`) — trivial 1-line `setApiErrors({})` in `resetCopyState` and prefill `useEffect`.
- **Missing loading feedback while `isCopiedReplacementsLoading` disables Save (`ForwardEdit.tsx:586-592`)**: `low` (rejected) — transient fetch state; disabling Save already prevents premature submission.
- **Unchecking copy checkbox without selecting wipes manual edits (`ForwardEdit.tsx:149-154`)**: `low` (rejected) — unlikely in everyday use and AC-5 specifies resetting to `DEFAULT_RULE` on uncheck.
- **No automated tests for copy-from-existing-rule prefill, reset, replacement copying, and partial failure (`ForwardEdit.test.tsx`)**: `high` (`patch`) — verified no test in `web/src/` renders `ForwardEdit` or exercises the copy/prefill/replacement-copy flows.
