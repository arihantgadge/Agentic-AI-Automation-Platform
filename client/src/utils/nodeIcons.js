import { ClockIcon, CubeIcon, DiscordLogoIcon, EnvelopeOpenIcon, EnvelopeSimpleIcon, FileTextIcon, GitBranchIcon, GitMergeIcon, GlobeIcon, ListChecksIcon, PaperPlaneTiltIcon, PlayIcon, RowsIcon, ShuffleIcon, SlackLogoIcon, SparkleIcon, TableIcon, TagIcon, TimerIcon, WebhooksLogoIcon } from '@phosphor-icons/react';

/** Maps the catalog's `icon` names (set by the server) to Phosphor components. */
const ICONS = {
  Clock: ClockIcon,
  FileText: FileTextIcon,
  GitBranch: GitBranchIcon,
  Globe: GlobeIcon,
  ListChecks: ListChecksIcon,
  Mail: EnvelopeSimpleIcon,
  MailOpen: EnvelopeOpenIcon,
  Merge: GitMergeIcon,
  MessageCircle: DiscordLogoIcon,
  MessageSquare: SlackLogoIcon,
  Play: PlayIcon,
  Send: PaperPlaneTiltIcon,
  Sheet: TableIcon,
  Shuffle: ShuffleIcon,
  Sparkles: SparkleIcon,
  Table: RowsIcon,
  Tags: TagIcon,
  Timer: TimerIcon,
  Webhook: WebhooksLogoIcon,
};

export function nodeIcon(name) {
  return ICONS[name] || CubeIcon;
}

/** Visual style per node category. */
export const CATEGORY_STYLES = {
  trigger: {
    label: 'Trigger',
    icon: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    accent: 'border-l-emerald-500',
    hex: '#10b981',
  },
  action: {
    label: 'Action',
    icon: 'bg-blue-100 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300',
    accent: 'border-l-blue-500',
    hex: '#3b82f6',
  },
  ai: {
    label: 'AI',
    icon: 'bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
    accent: 'border-l-violet-500',
    hex: '#8b5cf6',
  },
  logic: {
    label: 'Logic',
    icon: 'bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    accent: 'border-l-amber-500',
    hex: '#f59e0b',
  },
};
