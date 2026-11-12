import { Alert, Loading, Modal } from '@bernardoestrada/design-system';
import { Download } from '@bernardoestrada/design-system/icons';
import { useQuery } from '@tanstack/react-query';
import { errorText } from '../lib/api';

/**
 * Shows a generated .mobileconfig as text (icon data folded) with a download link.
 * `src` is the API path that returns the profile as text; `src?download=1` returns the file.
 */
export function ProfilePreview({ src, description, onClose }: { src: string; description: string; onClose: () => void }) {
  const xml = useQuery({
    queryKey: ['profile-preview', src],
    queryFn: async () => {
      const res = await fetch(src, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Request failed (${res.status})`);
      return res.text();
    },
    gcTime: 0,
  });
  // Base64 icon blobs make the XML unreadable; fold them for display.
  const shown = xml.data?.replace(/<data>\n[\s\S]*?<\/data>/g, (m) => `<data>… ${Math.round((m.length * 3) / 4 / 1024)} KB icon …</data>`);
  const clips = xml.data?.match(/com\.apple\.webClip\.managed/g)?.length ?? 0;
  return (
    <Modal
      open
      onClose={onClose}
      title="Profile preview"
      className="max-w-3xl"
      actions={
        <a className="btn btn-primary" href={`${src}?download=1`}>
          <Download className="size-4" /> Download .mobileconfig
        </a>
      }
    >
      <p className="mb-2 text-sm opacity-70">
        {description} {xml.data && `${clips} web clip${clips === 1 ? '' : 's'}.`} Icons are folded.
      </p>
      {xml.error ? (
        <Alert variant="error">{errorText(xml.error)}</Alert>
      ) : !shown ? (
        <Loading />
      ) : (
        <pre className="max-h-[60vh] overflow-auto rounded-box bg-base-200 p-3 text-xs leading-relaxed">{shown}</pre>
      )}
    </Modal>
  );
}
