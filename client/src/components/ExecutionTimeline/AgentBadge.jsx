import { AGENT_COLORS } from '@/utils/constants';

export default function AgentBadge({ agent }) {
  return (
    <span className={`inline-flex w-[5.5rem] shrink-0 justify-center rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${AGENT_COLORS[agent] || 'bg-stone-100 text-stone-600'}`}>
      {agent}
    </span>
  );
}
