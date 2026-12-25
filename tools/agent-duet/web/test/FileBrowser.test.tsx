import type { DirListing, Session } from '@agy-web/shared';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, api } from '../src/api';
import { FileBrowser } from '../src/components/FileBrowser';
import { makeSession } from './helpers';

describe('FileBrowser', () => {
  const rootListing: DirListing = {
    path: '',
    atRoot: false,
    entries: [
      { name: 'docs', type: 'dir', size: 0, mtime: '2026-07-23T00:00:00.000Z' },
      { name: 'src', type: 'dir', size: 0, mtime: '2026-07-23T00:00:00.000Z' },
      { name: 'z-file.txt', type: 'file', size: 2048, mtime: '2026-07-23T00:00:00.000Z' },
    ],
  };

  const srcListing: DirListing = {
    path: 'src',
    atRoot: false,
    entries: [
      { name: 'index.ts', type: 'file', size: 512, mtime: '2026-07-23T00:00:00.000Z' },
    ],
  };

  beforeEach(() => {
    vi.spyOn(api, 'listFiles').mockImplementation(async (_id, relPath = '.') => {
      if (relPath === 'src') return srcListing;
      if (relPath === '..') {
        return {
          path: '..',
          atRoot: true,
          entries: [{ name: 'alpha', type: 'dir', size: 0, mtime: '2026-07-23T00:00:00.000Z' }],
        };
      }
      return rootListing;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders server-sorted listing with a single download link per file row', async () => {
    const session = makeSession();
    render(<FileBrowser session={session} onClose={vi.fn()} />);

    await screen.findByText('docs');

    const listItems = screen.getAllByRole('listitem');
    expect(listItems[0]).toHaveTextContent('docs');
    expect(listItems[1]).toHaveTextContent('src');
    expect(listItems[2]).toHaveTextContent('z-file.txt');

    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAccessibleName('Download z-file.txt');
    expect(links[0]).toHaveAttribute(
      'href',
      `/api/sessions/${session.id}/files/download?path=z-file.txt`,
    );
  });

  it('enters directory on click, builds nested download URL, and disables .. at workspace root', async () => {
    const user = userEvent.setup();
    const session = makeSession();
    render(<FileBrowser session={session} onClose={vi.fn()} />);

    await screen.findByRole('button', { name: /src/ });
    await user.click(screen.getByRole('button', { name: /src/ }));

    expect(api.listFiles).toHaveBeenCalledWith(session.id, 'src');
    await screen.findByText('index.ts');

    const nestedDownload = screen.getByRole('link', { name: 'Download index.ts' });
    expect(nestedDownload).toHaveAttribute(
      'href',
      `/api/sessions/${session.id}/files/download?path=${encodeURIComponent('src/index.ts')}`,
    );

    // Navigate up twice: src -> . -> .. (workspace root)
    await user.click(screen.getByLabelText('Parent directory'));
    await waitFor(() => expect(api.listFiles).toHaveBeenCalledWith(session.id, '.'));
    await screen.findByText('z-file.txt');

    const upBtn = screen.getByLabelText('Parent directory');
    expect(upBtn).not.toBeDisabled();
    await user.click(upBtn);

    await waitFor(() => expect(api.listFiles).toHaveBeenCalledWith(session.id, '..'));
    await screen.findByRole('button', { name: /alpha/ });
    expect(screen.getByLabelText('Parent directory')).toBeDisabled();
  });

  it('uploads files and handles 409 overwrite confirm retry', async () => {
    const user = userEvent.setup();
    const session = makeSession();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(true);

    const uploadSpy = vi
      .spyOn(api, 'uploadFiles')
      .mockRejectedValueOnce(
        new ApiRequestError(409, 'exists', 'File(s) already exist: notes.txt', undefined, [
          'notes.txt',
        ]),
      )
      .mockResolvedValueOnce({ uploaded: ['notes.txt'] });

    render(<FileBrowser session={session} onClose={vi.fn()} />);
    await screen.findByText('z-file.txt');

    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const input = screen.getByLabelText('Upload files input');
    await user.upload(input, file);

    await waitFor(() => expect(confirmSpy).toHaveBeenCalledTimes(1));
    expect(confirmSpy).toHaveBeenCalledWith('Overwrite 1 existing file?');

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(2));
    expect(uploadSpy.mock.calls[0]?.[0]).toBe(session.id);
    expect(uploadSpy.mock.calls[0]?.[2]).toBe('.');
    expect(uploadSpy.mock.calls[0]?.[3]).toMatchObject({ overwrite: false });

    expect(uploadSpy.mock.calls[1]?.[0]).toBe(session.id);
    expect(uploadSpy.mock.calls[1]?.[2]).toBe('.');
    expect(uploadSpy.mock.calls[1]?.[3]).toMatchObject({ overwrite: true });

    // Refreshes listing after overwrite upload succeeds
    await waitFor(() => expect(api.listFiles).toHaveBeenCalledTimes(2));
  });

  it('shows 413 size limit error and supports drag-and-drop upload', async () => {
    const session = makeSession();
    const uploadSpy = vi
      .spyOn(api, 'uploadFiles')
      .mockRejectedValueOnce(
        new ApiRequestError(413, 'file_too_large', 'Uploaded file exceeds the maximum allowed size'),
      );

    render(<FileBrowser session={session} onClose={vi.fn()} />);
    await screen.findByText('z-file.txt');

    const panel = screen.getByLabelText('Files panel');
    const bigFile = new File(['x'.repeat(100)], 'huge.bin', {
      type: 'application/octet-stream',
    });

    fireEvent.drop(panel, {
      dataTransfer: {
        files: [bigFile],
      },
    });

    await waitFor(() => expect(uploadSpy).toHaveBeenCalledTimes(1));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Uploaded file exceeds the maximum allowed size');
  });
});
