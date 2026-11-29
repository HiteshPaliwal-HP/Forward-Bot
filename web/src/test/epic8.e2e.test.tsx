/**
 * Frontend E2E Integration Tests for Story 8.1: Clone Forward Rule — UI Prefill
 *
 * Covers:
 * - AC-1: "Copy from existing forward" checkbox on /forwards/new, unchecked by default
 * - AC-2: Searchable dropdown appears when checked, sorted alphabetically, loading skeleton, error recovery
 * - AC-3: Selecting a rule prefills all panels, forces is_active: false, shows info banner & replacement preview
 * - AC-4: Sequential POST of replacement rules on save, redirect to /forwards, partial failure persistent toast
 * - AC-5: Unchecking / clearing resets form to DEFAULT_RULE and removes banner & preview
 * - AC-6: Checkbox is not rendered in edit mode (/forwards/:id/edit)
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import type { ForwardingRule, ReplacementRule } from '@/api/rules'

vi.mock('@/api/rules', () => ({
  rulesApi: {
    fetchRules: vi.fn(),
    fetchRule: vi.fn(),
    createRule: vi.fn(),
    updateRule: vi.fn(),
    enableRule: vi.fn(),
    disableRule: vi.fn(),
    fetchReplacementRules: vi.fn(),
    createReplacementRule: vi.fn(),
    updateReplacementRule: vi.fn(),
    deleteReplacementRule: vi.fn(),
  },
}))

vi.mock('@/api/sources', () => ({
  sourcesApi: {
    fetchSources: vi.fn().mockResolvedValue({
      items: [
        { id: 'src-1', display_name: 'Zeta News', telegram_id: '111', telegram_username: 'zeta_news' },
        { id: 'src-2', display_name: 'Alpha Alerts', telegram_id: '222', telegram_username: 'alpha_alerts' },
      ],
    }),
  },
}))

vi.mock('@/api/media', () => ({
  mediaApi: {
    fetchReplacementImages: vi.fn().mockResolvedValue([]),
  },
}))

vi.mock('@/api/telegram', () => ({
  telegramApi: {
    fetchDialogs: vi.fn().mockResolvedValue({ connected: false, dialogs: [] }),
  },
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

import ForwardsList from '@/pages/ForwardsList'
import ForwardEdit from '@/pages/ForwardEdit'
import { rulesApi } from '@/api/rules'
import { toast } from 'sonner'

const mockRulesApi = rulesApi as unknown as {
  fetchRules: Mock
  fetchRule: Mock
  createRule: Mock
  fetchReplacementRules: Mock
  createReplacementRule: Mock
}

const mockToast = toast as unknown as {
  success: Mock
  error: Mock
}

function makeRule(overrides: Partial<ForwardingRule> = {}): ForwardingRule {
  return {
    id: 'rule-1',
    source_id: 'src-1',
    destination_channel: '@zeta_dest',
    is_active: true,
    keyword_match_mode: 'regex',
    block_keywords: ['spam'],
    allow_keywords: ['breaking'],
    media_type_filter: ['text', 'photo'],
    remove_links: true,
    remove_hashtags: false,
    remove_mentions: true,
    forward_media: 'caption_only',
    sampling: { n: 4 },
    time_window: {
      days_of_week: ['monday', 'tuesday'],
      start_time: '09:00',
      end_time: '17:00',
      timezone: 'UTC',
    },
    attribution: { enabled: true, position: 'suffix', format: 'Via {source_name}' },
    auto_replace_source_refs: { enabled: true, replacement: '@replacement', replace_display_name: true },
    media_replacement: { enabled: false, replacement_image_path: null, replacement_caption_mode: 'use_source' },
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function makeReplacement(overrides: Partial<ReplacementRule> = {}): ReplacementRule {
  return {
    id: 'rep-1',
    forwarding_rule_id: 'rule-1',
    search_text: 'old_term',
    replacement_text: 'new_term',
    match_mode: 'literal',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function renderApp(initialPath = '/forwards') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/forwards" element={<ForwardsList />} />
          <Route path="/forwards/new" element={<ForwardEdit />} />
          <Route path="/forwards/:id/edit" element={<ForwardEdit />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Epic 8 Frontend E2E: Story 8.1 — Clone Forward Rule UI Prefill', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRulesApi.fetchRules.mockResolvedValue({
      items: [
        makeRule({ id: 'rule-zeta', source_id: 'src-1', destination_channel: '@zeta_dest', is_active: true }),
        makeRule({ id: 'rule-alpha', source_id: 'src-2', destination_channel: '@alpha_dest', is_active: false }),
      ],
      total: 2,
      page: 1,
      page_size: 200,
    })
    mockRulesApi.fetchReplacementRules.mockResolvedValue({
      items: [
        makeReplacement({ id: 'rep-1', search_text: 'foo', replacement_text: 'bar', match_mode: 'literal', is_active: true }),
        makeReplacement({ id: 'rep-2', search_text: '\\btest\\b', replacement_text: 'prod', match_mode: 'regex', is_active: false }),
      ],
    })
    mockRulesApi.createRule.mockResolvedValue(makeRule({ id: 'created-rule-1', is_active: false }))
    mockRulesApi.createReplacementRule.mockResolvedValue(makeReplacement({ id: 'created-rep' }))
  })

  it('completes full clone flow: ForwardsList -> /forwards/new -> search & select -> modify -> save -> redirect to /forwards', async () => {
    let resolveRules!: (val: unknown) => void
    // First call is ForwardsList, second call is ForwardEdit copy dropdown
    mockRulesApi.fetchRules
      .mockResolvedValueOnce({
        items: [makeRule({ id: 'rule-zeta', source_id: 'src-1', destination_channel: '@zeta_dest', is_active: true })],
        total: 1,
        page: 1,
        page_size: 50,
      })
      .mockImplementationOnce(() => new Promise(resolve => { resolveRules = resolve }))

    renderApp('/forwards')

    // 1. Navigate from ForwardsList to /forwards/new
    const newForwardLink = await screen.findByRole('link', { name: /new forward/i })
    fireEvent.click(newForwardLink)

    expect(await screen.findByRole('heading', { name: /create forward/i })).toBeInTheDocument()

    // AC-1: Checkbox is unchecked by default and dropdown is not rendered
    const checkbox = screen.getByLabelText(/copy from existing forward/i)
    expect(checkbox).not.toBeChecked()
    expect(screen.queryByText('Select a forward to copy…')).not.toBeInTheDocument()

    // AC-2: Checking shows loading skeleton while fetching, then sorted searchable dropdown
    fireEvent.click(checkbox)
    expect(screen.getByText('Loading existing forwards…')).toBeInTheDocument()

    resolveRules({
      items: [
        makeRule({ id: 'rule-zeta', source_id: 'src-1', destination_channel: '@zeta_dest', is_active: true }),
        makeRule({ id: 'rule-alpha', source_id: 'src-2', destination_channel: '@alpha_dest', is_active: false }),
      ],
      total: 2,
      page: 1,
      page_size: 200,
    })

    const dropdownTrigger = await screen.findByText('Select a forward to copy…')
    fireEvent.click(dropdownTrigger)

    // Verify alphabetical sorting: Alpha Alerts before Zeta News
    const alphaOpt = await screen.findByText('Alpha Alerts → @alpha_dest')
    const zetaOpt = screen.getByText('Zeta News → @zeta_dest')
    expect(alphaOpt.compareDocumentPosition(zetaOpt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    // Filter using search input
    const searchInput = screen.getByPlaceholderText('Type to filter forwards...')
    fireEvent.change(searchInput, { target: { value: 'Zeta' } })
    expect(screen.queryByText('Alpha Alerts → @alpha_dest')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('Zeta News → @zeta_dest'))

    // AC-3: Info banner, form prefill (with is_active forced false), and replacement summary
    expect(await screen.findByText(/Prefilled from:/i)).toBeInTheDocument()
    expect(await screen.findByText('2 rule(s) to copy')).toBeInTheDocument()

    // Open Basic & Replacements panels to inspect prefilled fields and preview table
    const destInput = screen.getByPlaceholderText(/@my_destination_channel/i)
    expect(destInput).toHaveValue('@zeta_dest')

    // Modify destination before saving
    fireEvent.change(destInput, { target: { value: '@cloned_dest' } })
    expect(destInput).toHaveValue('@cloned_dest')

    // AC-4: Save creates rule with is_active: false + modified destination, copies replacements sequentially, then navigates to /forwards
    const callOrder: string[] = []
    mockRulesApi.createReplacementRule.mockImplementation(async (_id: string, payload: { search_text: string }) => {
      callOrder.push(payload.search_text)
      return makeReplacement({ search_text: payload.search_text })
    })

    fireEvent.click(screen.getByRole('button', { name: /save rule/i }))

    await waitFor(() => {
      expect(mockRulesApi.createRule).toHaveBeenCalledWith(
        expect.objectContaining({
          source_id: 'src-1',
          destination_channel: '@cloned_dest',
          is_active: false,
          sampling: { n: 4 },
          remove_links: true,
          forward_media: 'caption_only',
        })
      )
    })

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^forwards$/i })).toBeInTheDocument()
    })

    expect(callOrder).toEqual(['foo', '\\btest\\b'])
    expect(mockToast.success).toHaveBeenCalledWith('Rule and replacement rules created successfully.')
  })

  it('resets form, banner, and replacement preview when unchecking copy checkbox (AC-5)', async () => {
    renderApp('/forwards/new?panels=basic,replacements')

    const checkbox = await screen.findByLabelText(/copy from existing forward/i)
    fireEvent.click(checkbox)
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Zeta News → @zeta_dest'))

    expect(await screen.findByText('These replacement rules will be copied when you save.')).toBeInTheDocument()
    expect(screen.getByDisplayValue('@zeta_dest')).toBeInTheDocument()

    // Uncheck checkbox -> resets to DEFAULT_RULE
    fireEvent.click(checkbox)

    expect(checkbox).not.toBeChecked()
    expect(screen.queryByText(/Prefilled from:/i)).not.toBeInTheDocument()
    expect(screen.queryByText('These replacement rules will be copied when you save.')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('@zeta_dest')).not.toBeInTheDocument()
  })

  it('shows error toast and reverts checkbox when fetching existing forwards fails (AC-2)', async () => {
    mockRulesApi.fetchRules.mockRejectedValueOnce(new Error('Network down'))
    renderApp('/forwards/new')

    const checkbox = await screen.findByLabelText(/copy from existing forward/i)
    fireEvent.click(checkbox)

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalledWith('Failed to load existing forwards — cannot prefill.')
    })
    expect(checkbox).not.toBeChecked()
  })

  it('shows persistent destructive toast on partial replacement copy failure and still redirects to /forwards (AC-4)', async () => {
    mockRulesApi.createReplacementRule
      .mockResolvedValueOnce(makeReplacement({ search_text: 'foo' }))
      .mockRejectedValueOnce(new Error('HTTP 500'))

    renderApp('/forwards/new')

    fireEvent.click(await screen.findByLabelText(/copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Zeta News → @zeta_dest'))

    await waitFor(() => {
      expect(screen.getByText('2 rule(s) to copy')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /save rule/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^forwards$/i })).toBeInTheDocument()
    })
    expect(mockToast.error).toHaveBeenCalledWith(
      'Rule created, but failed to copy replacements: \\btest\\b',
      { duration: Infinity }
    )
  })

  it('does not render copy checkbox in edit mode (AC-6)', async () => {
    mockRulesApi.fetchRule.mockResolvedValue(makeRule({ id: 'rule-zeta' }))
    renderApp('/forwards/rule-zeta/edit')

    expect(await screen.findByRole('heading', { name: /edit forward/i })).toBeInTheDocument()
    expect(screen.queryByLabelText(/copy from existing forward/i)).not.toBeInTheDocument()
  })
})
