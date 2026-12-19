import { ConversationRoom } from '@/components/ConversationRoom';

export const dynamic = 'force-dynamic';

export default function ConversationDetailPage({
  params,
}: {
  params: { id: string };
}) {
  return <ConversationRoom conversationId={params.id} />;
}
