import { useState } from 'react';
import { useRouter } from 'next/router';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { workflowApi } from '@/services/workflowApi';
import { getErrorMessage } from '@/services/api';
import { toast } from '@/store/uiStore';

/** Creates a blank workflow (with a manual trigger) and opens it in the editor. */
export default function CreateWorkflowModal({ open, onClose }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const wf = await workflowApi.create({
        name: name.trim() || 'Untitled workflow',
        description: description.trim(),
        nodes: [
          {
            id: 'trigger',
            type: 'agentNode',
            position: { x: 0, y: 0 },
            data: { label: 'Manual trigger', nodeType: 'trigger.manual', config: {} },
          },
        ],
        edges: [],
      });
      router.push(`/workflows/${wf.id}`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not create workflow'));
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title="New workflow" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Invoice routing" maxLength={120} autoFocus />
        <div>
          <label htmlFor="new-wf-desc" className="mb-1.5 block text-sm font-medium text-stone-700 dark:text-stone-300">
            Description <span className="font-normal text-stone-400">(optional)</span>
          </label>
          <textarea
            id="new-wf-desc"
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="block w-full rounded-lg border border-stone-200 bg-white px-3 py-2 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 dark:border-stone-700 dark:bg-stone-900"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Create and open
          </Button>
        </div>
      </form>
    </Modal>
  );
}
