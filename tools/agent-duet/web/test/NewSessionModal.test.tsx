import type { AgyConversation, AgyModel, DirListing } from '@agy-web/shared';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, api } from '../src/api';
import { NewSessionModal } from '../src/components/NewSessionModal';

describe('NewSessionModal', () => {
  const defaultModels: AgyModel[] = [
    { id: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' },
    { id: 'gemini-neon-medium', label: 'Gemini Neon (Medium)' },
  ];

  const defaultConversations: AgyConversation[] = [
    {
      id: '11111111-1111-1111-1111-111111111111',
      size: '12.4 MB',
      modified: '2026-07-23 01:04',
      status: 'idle',
      title: 'Fix Auth Flow',
    },
    {
      id: '22222222-2222-2222-2222-222222222222',
      size: '4.1 MB',
      modified: '2026-07-22 18:30',
      status: 'idle',
      title: 'Refactor Terminal',
    },
  ];

  const rootDirs: DirListing = {
    path: '',
    entries: [
      { name: 'parent', type: 'dir', size: 0, mtime: '2026-07-23T00:00:00.000Z' },
      { name: 'other', type: 'dir', size: 0, mtime: '2026-07-23T00:00:00.000Z' },
    ],
  };

  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(api, 'listModels').mockResolvedValue({ models: defaultModels });
    vi.spyOn(api, 'listConversations').mockResolvedValue({
      conversations: defaultConversations,
    });
    vi.spyOn(api, 'listDirs').mockImplementation(async (relPath = '') => {
      if (relPath === 'parent') {
        return {
          path: 'parent',
          entries: [{ name: 'nested', type: 'dir', size: 0, mtime: '2026-07-23T00:00:00.000Z' }],
        };
      }
      return rootDirs;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('populates models and conversations selects and submits selected options', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockResolvedValue({ id: 'new1234567' });
    const onClose = vi.fn();

    render(<NewSessionModal onClose={onClose} onCreate={onCreate} />);

    const modelSelect = await screen.findByLabelText('Model');
    await waitFor(() => expect(modelSelect).not.toBeDisabled());
    expect(screen.getByRole('option', { name: 'Default (agy setting)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Gemini Helium (Medium)' })).toBeInTheDocument();

    const convSelect = screen.getByLabelText('Resume conversation');
    expect(screen.getByRole('option', { name: 'New conversation' })).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Fix Auth Flow — 2026-07-23 01:04 (idle)' }),
    ).toBeInTheDocument();

    await user.selectOptions(modelSelect, 'gemini-helium-medium');
    await user.selectOptions(convSelect, '11111111-1111-1111-1111-111111111111');

    // Choosing conversation sets default name when untouched
    expect(screen.getByLabelText('Session name')).toHaveValue('Fix Auth Flow');

    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: 'Fix Auth Flow',
      dirMode: 'existing',
      path: '.',
      model: 'gemini-helium-medium',
      mode: 'default',
      conversationId: '11111111-1111-1111-1111-111111111111',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders free-text model input when models list is empty or errors', async () => {
    vi.spyOn(api, 'listModels').mockResolvedValueOnce({ models: [], error: 'agy not found' });

    render(<NewSessionModal onClose={vi.fn()} onCreate={vi.fn()} />);

    expect(await screen.findByText(/Model list unavailable/i)).toBeInTheDocument();
    const modelInput = screen.getByLabelText('Model');
    expect(modelInput.tagName).toBe('INPUT');
  });

  it('builds clone mode request {dirMode:"clone", gitUrl, path:"parent/repo"} via DirPicker', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockResolvedValue({ id: 'clone12345' });
    const onClose = vi.fn();

    render(<NewSessionModal onClose={onClose} onCreate={onCreate} />);

    await user.click(screen.getByRole('button', { name: 'Git clone' }));

    const urlInput = screen.getByLabelText('Git repository URL');
    await user.type(urlInput, 'https://github.com/acme/repo.git');

    // Target folder name auto-fills with .git stripped
    expect(screen.getByLabelText('Target folder name')).toHaveValue('repo');

    // Navigate into 'parent' via DirPicker and click 'Use this folder'
    await user.click(await screen.findByRole('button', { name: 'parent' }));
    await user.click(screen.getByRole('button', { name: 'Use this folder' }));

    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    expect(onCreate).toHaveBeenCalledWith({
      name: 'repo',
      dirMode: 'clone',
      gitUrl: 'https://github.com/acme/repo.git',
      path: 'parent/repo',
      mode: 'default',
    });
  });

  it('blocks submit on invalid folder name in New folder mode', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();

    render(<NewSessionModal onClose={vi.fn()} onCreate={onCreate} />);

    await user.click(screen.getByRole('button', { name: 'New folder' }));
    const folderInput = screen.getByLabelText('New folder name');
    await user.type(folderInput, '../escape');

    const createBtn = screen.getByRole('button', { name: 'Create' });
    expect(createBtn).toBeDisabled();
    expect(screen.getByText(/Use letters, numbers/i)).toBeInTheDocument();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('displays skip-permissions warning and renders server errors inline', async () => {
    const user = userEvent.setup();
    const onCreate = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiRequestError(409, 'max_sessions', 'Maximum number of running sessions (10) reached'),
      );
    const onClose = vi.fn();

    render(<NewSessionModal onClose={onClose} onCreate={onCreate} />);

    await user.click(screen.getByLabelText('Skip permissions'));
    expect(screen.getByText(/agent runs any command without asking/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Create' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Maximum number of running sessions (10) reached');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('shows conversation filter when more than 20 conversations exist', async () => {
    const user = userEvent.setup();
    const many: AgyConversation[] = Array.from({ length: 22 }, (_, i) => ({
      id: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
      size: '1.0 MB',
      modified: '2026-07-23 01:00',
      status: 'idle',
      title: i === 21 ? 'Special Needle Topic' : `Generic Session ${i}`,
    }));
    vi.spyOn(api, 'listConversations').mockResolvedValueOnce({ conversations: many });

    render(<NewSessionModal onClose={vi.fn()} onCreate={vi.fn()} />);

    const filterInput = await screen.findByLabelText('Filter conversations');
    await user.type(filterInput, 'Needle');

    expect(
      screen.getByRole('option', { name: /Special Needle Topic/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Generic Session 0/ })).not.toBeInTheDocument();
  });

  it('remembers last used model and mode in localStorage across modal opens', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn().mockResolvedValue({ id: 'pref123456' });

    const { unmount } = render(<NewSessionModal onClose={vi.fn()} onCreate={onCreate} />);

    const modelSelect = await screen.findByLabelText('Model');
    await waitFor(() => expect(modelSelect).not.toBeDisabled());
    await user.selectOptions(modelSelect, 'gemini-neon-medium');
    await user.click(screen.getByLabelText('Plan'));
    await user.click(screen.getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));
    unmount();

    render(<NewSessionModal onClose={vi.fn()} onCreate={onCreate} />);
    const reopenedModel = await screen.findByLabelText('Model');
    await waitFor(() => expect(reopenedModel).not.toBeDisabled());
    expect(reopenedModel).toHaveValue('gemini-neon-medium');
    expect(screen.getByLabelText('Plan')).toBeChecked();
  });
});
