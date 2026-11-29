import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import type { ForwardingRule, ReplacementRule } from '@/api/rules'

vi.mock('@/api/rules', () => ({
  rulesApi: {
    fetchRules: vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, page_size: 200 }),
    fetchRule: vi.fn(),
    createRule: vi.fn(),
    updateRule: vi.fn(),
    enableRule: vi.fn(),
    disableRule: vi.fn(),
    fetchReplacementRules: vi.fn().mockResolvedValue({ items: [] }),
    createReplacementRule: vi.fn(),
    updateReplacementRule: vi.fn(),
    deleteReplacementRule: vi.fn(),
  },
}))

vi.mock('@/api/sources', () => ({
  sourcesApi: {
    fetchSources: vi.fn().mockResolvedValue({
      items: [
        { id: 'src-1', display_name: 'Alpha Source', telegram_id: '111', telegram_username: 'alpha' },
        { id: 'src-2', display_name: 'Beta Source', telegram_id: '222', telegram_username: 'beta' },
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

import ForwardEdit from '../pages/ForwardEdit'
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
    destination_channel: '@dest_chan',
    is_active: true,
    keyword_match_mode: 'regex',
    block_keywords: ['spam'],
    allow_keywords: ['news'],
    media_type_filter: ['text', 'photo'],
    remove_links: true,
    remove_hashtags: false,
    remove_mentions: true,
    forward_media: 'caption_only',
    sampling: { n: 3 },
    time_window: null,
    attribution: { enabled: true, position: 'suffix', format: 'Via {source_name}' },
    auto_replace_source_refs: { enabled: false, replacement: null, replace_display_name: false },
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
    search_text: 'foo',
    replacement_text: 'bar',
    match_mode: 'literal',
    is_active: true,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...overrides,
  }
}

function renderForwardEdit(initialPath = '/forwards/new') {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/forwards/new" element={<ForwardEdit />} />
          <Route path="/forwards/:id/edit" element={<ForwardEdit />} />
          <Route path="/forwards" element={<div>Forwards List Page</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('ForwardEdit — Copy from existing forward', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockRulesApi.fetchRules.mockResolvedValue({
      items: [
        makeRule({ id: 'rule-1', source_id: 'src-1', destination_channel: '@dest_a', is_active: true }),
        makeRule({ id: 'rule-2', source_id: 'src-2', destination_channel: '@dest_b', is_active: false }),
      ],
      total: 2,
      page: 1,
      page_size: 200,
    })
    mockRulesApi.fetchReplacementRules.mockResolvedValue({
      items: [
        makeReplacement({ id: 'rep-1', search_text: 'hello', replacement_text: 'hi', match_mode: 'literal', is_active: true }),
        makeReplacement({ id: 'rep-2', search_text: '\\d+', replacement_text: 'NUM', match_mode: 'regex', is_active: false }),
      ],
    })
    mockRulesApi.createRule.mockResolvedValue(makeRule({ id: 'new-rule-99', is_active: false }))
    mockRulesApi.createReplacementRule.mockResolvedValue(makeReplacement({ id: 'created-rep' }))
  })

  it('does not render copy checkbox in edit mode', async () => {
    mockRulesApi.fetchRule.mockResolvedValue(makeRule({ id: 'rule-1' }))
    renderForwardEdit('/forwards/rule-1/edit')
    expect(await screen.findByText('Edit Forward')).toBeInTheDocument()
    expect(screen.queryByLabelText(/Copy from existing forward/i)).not.toBeInTheDocument()
  })

  it('prefills form with is_active forced to false, shows banner & replacement preview, and resets on clear', async () => {
    renderForwardEdit('/forwards/new?panels=replacements')

    const checkbox = await screen.findByLabelText(/Copy from existing forward/i)
    expect(checkbox).not.toBeChecked()

    fireEvent.click(checkbox)
    expect(checkbox).toBeChecked()

    const selectTrigger = await screen.findByText('Select a forward to copy…')
    fireEvent.click(selectTrigger)

    const option = await screen.findByText('Alpha Source → @dest_a')
    fireEvent.click(option)

    await waitFor(() => {
      expect(screen.getByText(/Prefilled from:/i)).toBeInTheDocument()
    })
    expect(screen.getAllByText('Alpha Source → @dest_a').length).toBeGreaterThanOrEqual(1)
    expect(await screen.findByText('These replacement rules will be copied when you save.')).toBeInTheDocument()
    expect(screen.getByText('hello')).toBeInTheDocument()
    expect(screen.getByText('2 rule(s) to copy')).toBeInTheDocument()

    // Clear prefill via banner dismiss button and verify form/banner/preview reset
    expect(screen.getByDisplayValue('@dest_a')).toBeInTheDocument()
    fireEvent.click(screen.getByLabelText('Clear prefill'))
    expect(screen.queryByText(/Prefilled from:/i)).not.toBeInTheDocument()
    expect(screen.queryByText('These replacement rules will be copied when you save.')).not.toBeInTheDocument()
    expect(screen.queryByDisplayValue('@dest_a')).not.toBeInTheDocument()

    // Re-select rule and verify Save sends is_active: false even though source rule had is_active: true
    fireEvent.click(await screen.findByLabelText(/Copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Alpha Source → @dest_a'))
    expect(await screen.findByText('These replacement rules will be copied when you save.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Save Rule/i }))
    await waitFor(() => {
      expect(mockRulesApi.createRule).toHaveBeenCalledWith(
        expect.objectContaining({
          source_id: 'src-1',
          destination_channel: '@dest_a',
          is_active: false,
          remove_links: true,
          forward_media: 'caption_only',
          sampling: { n: 3 },
        })
      )
    })
  })

  it('shows error toast and clears preview when replacement rules fetch fails', async () => {
    mockRulesApi.fetchReplacementRules.mockRejectedValueOnce(new Error('Network error'))
    renderForwardEdit('/forwards/new?panels=replacements')

    fireEvent.click(await screen.findByLabelText(/Copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Alpha Source → @dest_a'))

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalledWith('Failed to load replacement rules for the selected forward.')
    })
    expect(screen.queryByText('These replacement rules will be copied when you save.')).not.toBeInTheDocument()
  })

  it('sequentially creates replacement rules on save and navigates to /forwards', async () => {
    const callOrder: string[] = []
    mockRulesApi.createReplacementRule.mockImplementation(async (_ruleId: string, payload: { search_text: string }) => {
      callOrder.push(payload.search_text)
      return makeReplacement({ search_text: payload.search_text })
    })

    renderForwardEdit('/forwards/new')

    fireEvent.click(await screen.findByLabelText(/Copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Alpha Source → @dest_a'))

    await waitFor(() => {
      expect(screen.getByText('2 rule(s) to copy')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Save Rule/i }))

    await waitFor(() => {
      expect(screen.getByText('Forwards List Page')).toBeInTheDocument()
    })
    expect(callOrder).toEqual(['hello', '\\d+'])
    expect(mockRulesApi.createReplacementRule).toHaveBeenNthCalledWith(1, 'new-rule-99', {
      search_text: 'hello',
      replacement_text: 'hi',
      match_mode: 'literal',
      is_active: true,
    })
    expect(mockRulesApi.createReplacementRule).toHaveBeenNthCalledWith(2, 'new-rule-99', {
      search_text: '\\d+',
      replacement_text: 'NUM',
      match_mode: 'regex',
      is_active: false,
    })
    expect(mockToast.success).toHaveBeenCalledWith('Rule and replacement rules created successfully.')
  })

  it('shows persistent error toast with failed search_text on partial replacement failure and still navigates', async () => {
    mockRulesApi.createReplacementRule
      .mockResolvedValueOnce(makeReplacement({ search_text: 'hello' }))
      .mockRejectedValueOnce(new Error('Server error'))

    renderForwardEdit('/forwards/new')

    fireEvent.click(await screen.findByLabelText(/Copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Alpha Source → @dest_a'))

    await waitFor(() => {
      expect(screen.getByText('2 rule(s) to copy')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Save Rule/i }))

    await waitFor(() => {
      expect(screen.getByText('Forwards List Page')).toBeInTheDocument()
    })
    expect(mockToast.error).toHaveBeenCalledWith(
      'Rule created, but failed to copy replacements: \\d+',
      { duration: Infinity }
    )
  })

  it('recovers from fetchRules failure, preserves manual edits, and allows retrying', async () => {
    mockRulesApi.fetchRules.mockRejectedValueOnce(new Error('Network error'))

    renderForwardEdit('/forwards/new?panels=basic')

    const destInput = await screen.findByPlaceholderText(/@my_destination_channel/i)
    fireEvent.change(destInput, { target: { value: '@manual_dest' } })

    const checkbox = screen.getByLabelText(/Copy from existing forward/i)
    fireEvent.click(checkbox)

    await waitFor(() => {
      expect(mockToast.error).toHaveBeenCalledWith('Failed to load existing forwards — cannot prefill.')
    })
    expect(checkbox).not.toBeChecked()
    expect(screen.getByDisplayValue('@manual_dest')).toBeInTheDocument()

    // Re-checking retries fetchRules and succeeds
    fireEvent.click(checkbox)
    expect(await screen.findByText('Select a forward to copy…')).toBeInTheDocument()
  })

  it('disables Save Rule and blocks Ctrl+Enter while replacement rules are loading or createRule is pending', async () => {
    let resolveReplacements!: (value: { items: ReplacementRule[] }) => void
    mockRulesApi.fetchReplacementRules.mockImplementationOnce(
      () => new Promise(resolve => { resolveReplacements = resolve })
    )

    let resolveCreate!: (value: ForwardingRule) => void
    mockRulesApi.createRule.mockImplementationOnce(
      () => new Promise(resolve => { resolveCreate = resolve })
    )

    renderForwardEdit('/forwards/new')

    fireEvent.click(await screen.findByLabelText(/Copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Alpha Source → @dest_a'))

    const saveBtn = screen.getByRole('button', { name: /Save Rule/i })
    await waitFor(() => {
      expect(saveBtn).toBeDisabled()
    })

    // Ctrl+Enter is blocked while replacements are loading
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true })
    expect(mockRulesApi.createRule).not.toHaveBeenCalled()

    resolveReplacements({ items: [] })
    await waitFor(() => {
      expect(saveBtn).not.toBeDisabled()
    })

    // Ctrl+Enter submits once, and a second Ctrl+Enter while pending is ignored
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true })
    await waitFor(() => {
      expect(mockRulesApi.createRule).toHaveBeenCalledTimes(1)
    })
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true })
    expect(mockRulesApi.createRule).toHaveBeenCalledTimes(1)

    resolveCreate(makeRule({ id: 'new-rule-100', is_active: false }))
    await waitFor(() => {
      expect(screen.getByText('Forwards List Page')).toBeInTheDocument()
    })
  })

  it('creates rule with standard toast and no replacement calls when copiedReplacements is empty', async () => {
    mockRulesApi.fetchReplacementRules.mockResolvedValueOnce({ items: [] })

    renderForwardEdit('/forwards/new')

    fireEvent.click(await screen.findByLabelText(/Copy from existing forward/i))
    fireEvent.click(await screen.findByText('Select a forward to copy…'))
    fireEvent.click(await screen.findByText('Alpha Source → @dest_a'))

    await waitFor(() => {
      expect(screen.getByText(/Prefilled from:/i)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Save Rule/i })).not.toBeDisabled()
    })

    fireEvent.click(screen.getByRole('button', { name: /Save Rule/i }))

    await waitFor(() => {
      expect(screen.getByText('Forwards List Page')).toBeInTheDocument()
    })
    expect(mockRulesApi.createReplacementRule).not.toHaveBeenCalled()
    expect(mockToast.success).toHaveBeenCalledWith('Rule created successfully.')
  })
})
