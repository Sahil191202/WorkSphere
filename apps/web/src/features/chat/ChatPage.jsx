import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Hash,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  Send,
  SmilePlus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Badge } from '../../components/ui/Badge.jsx';
import { Button } from '../../components/ui/Button.jsx';
import { AlertBanner, EmptyState, Skeleton, useToastStore } from '../../components/ui/Feedback.jsx';
import { Input, Select } from '../../components/ui/FormControls.jsx';
import { Modal } from '../../components/ui/Overlays.jsx';
import { apiClient } from '../../lib/apiClient.js';
import { hasRolePermission, PERMISSIONS } from '../../lib/permissions.js';
import { getSocket } from '../../lib/socketClient.js';
import { useAuthStore } from '../../stores/authStore.js';

const QUICK_EMOJIS = ['👍', '✅', '👀', '🎉'];

export function ChatPage() {
  const { orgId } = useParams();
  const queryClient = useQueryClient();
  const pushToast = useToastStore((s) => s.push);
  const currentUser = useAuthStore((s) => s.user);
  const { orgInfo } = useOutletContext() || {};
  const myRole = orgInfo?.myRole;

  const canCreatePublic = hasRolePermission(myRole, PERMISSIONS.CHANNEL_CREATE_PUBLIC);
  const canReadDirectory = hasRolePermission(myRole, PERMISSIONS.MEMBER_READ_DIRECTORY);
  const canSend = hasRolePermission(myRole, PERMISSIONS.MESSAGE_SEND);

  const [activeChannelId, setActiveChannelId] = useState(null);
  const [mobileShowThread, setMobileShowThread] = useState(false);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  const [onlineUserIds, setOnlineUserIds] = useState(new Set());
  const [typingUsers, setTypingUsers] = useState({});
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editingText, setEditingText] = useState('');
  const [reactPickerMsgId, setReactPickerMsgId] = useState(null);

  // Create Channel Modal
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [newChannel, setNewChannel] = useState({ type: 'ORG_PUBLIC', name: '', description: '' });
  const [channelErr, setChannelErr] = useState('');

  // New DM Modal
  const [dmModalOpen, setDmModalOpen] = useState(false);
  const [dmUserId, setDmUserId] = useState('');

  const bottomRef = useRef(null);
  const typingTimerRef = useRef(null);

  const { data: channels = [], isLoading: channelsLoading } = useQuery({
    queryKey: ['channels', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/channels`);
      return res.data.data.channels;
    },
  });

  const { data: members = [] } = useQuery({
    queryKey: ['members-picker', orgId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/members?limit=100`);
      return res.data.data.members;
    },
    enabled: canReadDirectory,
  });

  useEffect(() => {
    if (!activeChannelId && channels.length > 0) {
      setActiveChannelId(channels[0]._id);
    }
  }, [channels, activeChannelId]);

  const activeChannel = useMemo(
    () => channels.find((c) => c._id === activeChannelId) || null,
    [channels, activeChannelId]
  );

  // Fetch initial messages page for active channel
  const { isLoading: messagesLoading } = useQuery({
    queryKey: ['channel-messages', orgId, activeChannelId],
    queryFn: async () => {
      const res = await apiClient.get(`/orgs/${orgId}/channels/${activeChannelId}/messages?limit=30`);
      const list = res.data.data.messages || [];
      setMessages(list);
      setHasMore(Boolean(res.data.meta?.hasMore));
      setNextCursor(res.data.meta?.nextCursor || null);
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'auto' }), 30);
      return list;
    },
    enabled: Boolean(activeChannelId),
  });

  // Socket.IO connection, workspace presence, channel room subscription & live events
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !orgId) return;

    socket.emit('workspace:join', { orgId }, (ack) => {
      if (ack?.ok && ack.data?.onlineUserIds) {
        setOnlineUserIds(new Set(ack.data.onlineUserIds));
      }
    });

    const onPresence = ({ orgId: evtOrg, userId, status }) => {
      if (evtOrg !== orgId) return;
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        if (status === 'online') next.add(userId);
        else next.delete(userId);
        return next;
      });
    };

    socket.on('presence:update', onPresence);
    return () => {
      socket.off('presence:update', onPresence);
    };
  }, [orgId]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket || !orgId || !activeChannelId) return;

    socket.emit('channel:join', { orgId, channelId: activeChannelId });

    const onCreated = ({ message }) => {
      if (String(message.channelId) !== String(activeChannelId)) return;
      setMessages((prev) =>
        prev.some((m) => m._id === message._id) ? prev : [...prev, message]
      );
      setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
    };

    const onUpdated = ({ message }) => {
      if (String(message.channelId) !== String(activeChannelId)) return;
      setMessages((prev) => prev.map((m) => (m._id === message._id ? message : m)));
    };

    const onDeleted = ({ channelId, messageId, message }) => {
      if (String(channelId) !== String(activeChannelId)) return;
      setMessages((prev) => prev.map((m) => (m._id === messageId ? message : m)));
    };

    const onReact = ({ message }) => {
      if (String(message.channelId) !== String(activeChannelId)) return;
      setMessages((prev) => prev.map((m) => (m._id === message._id ? message : m)));
    };

    const onTyping = ({ channelId, userId, isTyping }) => {
      if (String(channelId) !== String(activeChannelId) || userId === currentUser?._id) return;
      setTypingUsers((prev) => {
        const next = { ...prev };
        if (isTyping) next[userId] = Date.now();
        else delete next[userId];
        return next;
      });
    };

    socket.on('message:created', onCreated);
    socket.on('message:updated', onUpdated);
    socket.on('message:deleted', onDeleted);
    socket.on('reaction:updated', onReact);
    socket.on('typing:update', onTyping);

    return () => {
      socket.emit('channel:leave', { orgId, channelId: activeChannelId });
      socket.off('message:created', onCreated);
      socket.off('message:updated', onUpdated);
      socket.off('message:deleted', onDeleted);
      socket.off('reaction:updated', onReact);
      socket.off('typing:update', onTyping);
      setTypingUsers({});
    };
  }, [orgId, activeChannelId, currentUser?._id]);

  const loadOlderMessages = async () => {
    if (!nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const res = await apiClient.get(
        `/orgs/${orgId}/channels/${activeChannelId}/messages?limit=30&cursor=${nextCursor}`
      );
      const older = res.data.data.messages || [];
      setMessages((prev) => [...older, ...prev]);
      setHasMore(Boolean(res.data.meta?.hasMore));
      setNextCursor(res.data.meta?.nextCursor || null);
    } finally {
      setLoadingOlder(false);
    }
  };

  const createChannel = useMutation({
    mutationFn: async (payload) => {
      const res = await apiClient.post(`/orgs/${orgId}/channels`, payload);
      return res.data.data.channel;
    },
    onSuccess: (ch) => {
      setChannelModalOpen(false);
      setDmModalOpen(false);
      setChannelErr('');
      setNewChannel({ type: 'ORG_PUBLIC', name: '', description: '' });
      setDmUserId('');
      queryClient.invalidateQueries({ queryKey: ['channels', orgId] });
      setActiveChannelId(ch._id);
      setMobileShowThread(true);
      pushToast({ type: 'success', message: 'Conversation ready' });
    },
    onError: (err) => {
      setChannelErr(err.response?.data?.error?.message || 'Unable to create channel');
    },
  });

  const handleSelectChannel = (chId) => {
    setActiveChannelId(chId);
    setMobileShowThread(true);
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || !activeChannelId || sending) return;

    const clientMessageId = crypto.randomUUID();
    setDraft('');
    setSending(true);

    const socket = getSocket();
    socket?.emit('message:typing', { orgId, channelId: activeChannelId, isTyping: false });

    try {
      if (socket?.connected) {
        await new Promise((resolve) => {
          socket.emit(
            'message:send',
            { orgId, channelId: activeChannelId, clientMessageId, content },
            (ack) => {
              if (!ack?.ok) {
                pushToast({
                  type: 'error',
                  message: ack?.error?.message || 'Failed to send message',
                });
                setDraft(content);
              }
              resolve();
            }
          );
        });
      } else {
        const res = await apiClient.post(`/orgs/${orgId}/channels/${activeChannelId}/messages`, {
          content,
          clientMessageId,
        });
        const msg = res.data.data.message;
        setMessages((prev) => (prev.some((m) => m._id === msg._id) ? prev : [...prev, msg]));
        setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
      }
    } catch (err) {
      setDraft(content);
      pushToast({
        type: 'error',
        message: err.response?.data?.error?.message || 'Failed to send message',
      });
    } finally {
      setSending(false);
    }
  };

  const handleDraftChange = (val) => {
    setDraft(val);
    const socket = getSocket();
    if (!socket?.connected || !activeChannelId) return;

    socket.emit('message:typing', { orgId, channelId: activeChannelId, isTyping: Boolean(val) });
    clearTimeout(typingTimerRef.current);
    if (val) {
      typingTimerRef.current = setTimeout(() => {
        socket.emit('message:typing', { orgId, channelId: activeChannelId, isTyping: false });
      }, 2000);
    }
  };

  const handleEditSave = async (messageId) => {
    const content = editingText.trim();
    if (!content) return;
    const socket = getSocket();
    if (socket?.connected) {
      socket.emit('message:edit', { orgId, channelId: activeChannelId, messageId, content });
    } else {
      await apiClient.patch(`/orgs/${orgId}/channels/${activeChannelId}/messages/${messageId}`, {
        content,
      });
    }
    setEditingMsgId(null);
  };

  const handleDelete = async (messageId) => {
    const socket = getSocket();
    if (socket?.connected) {
      socket.emit('message:delete', { orgId, channelId: activeChannelId, messageId });
    } else {
      await apiClient.delete(`/orgs/${orgId}/channels/${activeChannelId}/messages/${messageId}`);
    }
  };

  const handleReact = async (messageId, emoji) => {
    setReactPickerMsgId(null);
    const socket = getSocket();
    if (socket?.connected) {
      socket.emit('message:react', { orgId, channelId: activeChannelId, messageId, emoji });
    } else {
      await apiClient.post(
        `/orgs/${orgId}/channels/${activeChannelId}/messages/${messageId}/reactions`,
        { emoji }
      );
    }
  };

  function getChannelDisplayName(ch) {
    if (!ch) return '';
    if (ch.type === 'DM') {
      const other = (ch.participantIds || []).find(
        (p) => String(p._id || p) !== String(currentUser?._id)
      );
      return other?.name || ch.participantIds?.[0]?.name || 'Direct Message';
    }
    return ch.name || 'channel';
  }

  function getDmOnlineStatus(ch) {
    if (!ch || ch.type !== 'DM') return false;
    const other = (ch.participantIds || []).find(
      (p) => String(p._id || p) !== String(currentUser?._id)
    );
    return other ? onlineUserIds.has(String(other._id || other)) : false;
  }

  const roomChannels = channels.filter((c) => c.type !== 'DM' && c.type !== 'GROUP_DM');
  const dmChannels = channels.filter((c) => c.type === 'DM' || c.type === 'GROUP_DM');

  const activeTypingNames = Object.keys(typingUsers)
    .map((uid) => members.find((m) => String(m.userId?._id) === uid)?.userId?.name || 'Someone')
    .join(', ');

  const activeDmOnline = getDmOnlineStatus(activeChannel);

  return (
    <div className="flex h-[calc(100vh-6.5rem)] min-h-[520px] rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
      {/* Left Channel & DM Sidebar */}
      <aside
        className={`${
          mobileShowThread ? 'hidden md:flex' : 'flex'
        } w-full md:w-64 shrink-0 border-r border-[var(--border)] bg-[var(--surface-subtle)]/50 flex-col`}
      >
        <div className="flex h-12 items-center justify-between border-b border-[var(--border)] px-3.5 shrink-0">
          <span className="text-[13px] font-semibold text-[var(--text-primary)]">Conversations</span>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
            {onlineUserIds.size} online
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-2.5 space-y-5">
          <div>
            <div className="flex items-center justify-between px-2 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Channels
              </span>
              {canCreatePublic && (
                <button
                  type="button"
                  onClick={() => setChannelModalOpen(true)}
                  aria-label="New channel"
                  title="Create channel"
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {channelsLoading ? (
              <Skeleton className="h-8 w-full" />
            ) : roomChannels.length === 0 ? (
              <p className="px-2 py-1 text-[12px] text-[var(--text-muted)]">
                No channels yet
              </p>
            ) : (
              <div className="space-y-0.5">
                {roomChannels.map((ch) => (
                  <button
                    key={ch._id}
                    type="button"
                    onClick={() => handleSelectChannel(ch._id)}
                    className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] cursor-pointer transition-colors ${
                      ch._id === activeChannelId
                        ? 'bg-[var(--primary-subtle)] text-[var(--primary-text)] font-medium'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                    }`}
                  >
                    {ch.type === 'ORG_PRIVATE' ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Hash className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">{getChannelDisplayName(ch)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between px-2 mb-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Direct Messages
              </span>
              {canReadDirectory && (
                <button
                  type="button"
                  onClick={() => setDmModalOpen(true)}
                  aria-label="New direct message"
                  title="New direct message"
                  className="rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {dmChannels.length === 0 ? (
              <p className="px-2 py-1 text-[12px] text-[var(--text-muted)]">
                No direct messages
              </p>
            ) : (
              <div className="space-y-0.5">
                {dmChannels.map((ch) => {
                  const isOnline = getDmOnlineStatus(ch);
                  return (
                    <button
                      key={ch._id}
                      type="button"
                      onClick={() => handleSelectChannel(ch._id)}
                      className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[13px] cursor-pointer transition-colors ${
                        ch._id === activeChannelId
                          ? 'bg-[var(--primary-subtle)] text-[var(--primary-text)] font-medium'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-hover)]'
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          isOnline ? 'bg-[var(--success)]' : 'bg-[var(--border-strong)]'
                        }`}
                      />
                      <span className="truncate">{getChannelDisplayName(ch)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Chat Pane */}
      <section
        className={`${
          mobileShowThread ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 bg-[var(--surface)]`}
      >
        {!activeChannel ? (
          <div className="flex-1 flex items-center justify-center p-6">
            <EmptyState
              icon={MessageSquare}
              title="No conversation selected"
              description="Create a channel or start a direct message to collaborate in real time."
              action={
                canCreatePublic ? (
                  <Button size="sm" onClick={() => setChannelModalOpen(true)}>
                    <Plus className="h-4 w-4" /> Create channel
                  </Button>
                ) : null
              }
            />
          </div>
        ) : (
          <>
            <header className="flex h-12 items-center justify-between border-b border-[var(--border)] px-4 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  aria-label="Back to conversations"
                  className="md:hidden rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <span className="font-semibold text-[14px] text-[var(--text-primary)] truncate">
                  {activeChannel.type === 'DM'
                    ? getChannelDisplayName(activeChannel)
                    : `# ${getChannelDisplayName(activeChannel)}`}
                </span>
                <Badge tone="neutral">{activeChannel.type}</Badge>
                {activeChannel.type === 'DM' && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        activeDmOnline ? 'bg-[var(--success)]' : 'bg-[var(--border-strong)]'
                      }`}
                    />
                    {activeDmOnline ? 'Online' : 'Offline'}
                  </span>
                )}
              </div>
              {activeChannel.description && (
                <span className="hidden md:inline text-[12px] text-[var(--text-muted)] truncate max-w-xs">
                  {activeChannel.description}
                </span>
              )}
            </header>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
              {hasMore && (
                <div className="flex justify-center pb-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    loading={loadingOlder}
                    onClick={loadOlderMessages}
                  >
                    Load older messages
                  </Button>
                </div>
              )}

              {messagesLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-2/3" />
                  <Skeleton className="h-12 w-1/2" />
                </div>
              ) : messages.length === 0 ? (
                <div className="flex h-full items-center justify-center">
                  <div className="text-center space-y-1">
                    <p className="text-[14px] font-medium text-[var(--text-primary)]">
                      Start of {activeChannel.type === 'DM' ? getChannelDisplayName(activeChannel) : `#${getChannelDisplayName(activeChannel)}`}
                    </p>
                    <p className="text-[12px] text-[var(--text-muted)]">
                      No messages yet. Type below to send the first message.
                    </p>
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const senderId = String(msg.senderId?._id || msg.senderId);
                  const isOwn = senderId === String(currentUser?._id);
                  const isDeleted = Boolean(msg.deletedAt);
                  const canDeleteMsg =
                    !isDeleted && (isOwn || myRole === 'OWNER' || myRole === 'ADMIN');
                  const senderName = msg.senderId?.name || 'Member';

                  return (
                    <div
                      key={msg._id}
                      className="group flex items-start gap-3 rounded-md px-2.5 py-2 hover:bg-[var(--surface-subtle)]/70 transition-colors"
                    >
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]">
                        {senderName.slice(0, 1).toUpperCase()}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex items-baseline gap-2">
                            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                              {senderName}
                            </span>
                            <span className="text-[11px] text-[var(--text-muted)]">
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                            {msg.editedAt && !isDeleted && (
                              <span className="text-[11px] text-[var(--text-muted)]">(edited)</span>
                            )}
                          </div>

                          {!isDeleted && (
                            <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
                              <button
                                type="button"
                                onClick={() =>
                                  setReactPickerMsgId((cur) => (cur === msg._id ? null : msg._id))
                                }
                                title="Add reaction"
                                className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
                              >
                                <SmilePlus className="h-3.5 w-3.5" />
                              </button>
                              {isOwn && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(msg._id);
                                    setEditingText(msg.content);
                                  }}
                                  title="Edit"
                                  className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--surface-hover)] cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDeleteMsg && (
                                <button
                                  type="button"
                                  onClick={() => handleDelete(msg._id)}
                                  title="Delete"
                                  className="rounded p-1 text-[var(--danger-text)] hover:bg-[var(--danger-subtle)] cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {editingMsgId === msg._id ? (
                          <div className="mt-1.5 flex gap-2">
                            <input
                              type="text"
                              value={editingText}
                              onChange={(e) => setEditingText(e.target.value)}
                              className="h-8 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px]"
                            />
                            <Button size="sm" onClick={() => handleEditSave(msg._id)}>
                              Save
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingMsgId(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <p
                            className={`mt-0.5 text-[13px] whitespace-pre-wrap break-words ${
                              isDeleted
                                ? 'italic text-[var(--text-muted)]'
                                : 'text-[var(--text-secondary)]'
                            }`}
                          >
                            {msg.content}
                          </p>
                        )}

                        {reactPickerMsgId === msg._id && (
                          <div className="mt-1.5 inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-elevated)] px-2 py-1 shadow-[var(--shadow-sm)]">
                            {QUICK_EMOJIS.map((emoji) => (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => handleReact(msg._id, emoji)}
                                className="rounded px-1.5 py-0.5 text-[13px] hover:bg-[var(--surface-hover)] cursor-pointer"
                              >
                                {emoji}
                              </button>
                            ))}
                          </div>
                        )}

                        {msg.reactions?.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {msg.reactions.map((r) => {
                              const mine = r.userIds
                                .map(String)
                                .includes(String(currentUser?._id));
                              return (
                                <button
                                  key={r.emoji}
                                  type="button"
                                  onClick={() => handleReact(msg._id, r.emoji)}
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] cursor-pointer ${
                                    mine
                                      ? 'border-[var(--primary)] bg-[var(--primary-subtle)] text-[var(--primary-text)]'
                                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]'
                                  }`}
                                >
                                  <span>{r.emoji}</span>
                                  <span>{r.userIds.length}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={bottomRef} />
            </div>

            {activeTypingNames && (
              <div className="px-4 py-1 text-[11px] text-[var(--text-muted)] border-t border-[var(--border)]/50 bg-[var(--surface-subtle)]/40">
                {activeTypingNames} typing...
              </div>
            )}

            {canSend && (
              <form
                onSubmit={handleSendMessage}
                className="border-t border-[var(--border)] bg-[var(--surface-subtle)]/40 p-3 flex items-center gap-2 shrink-0"
              >
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  placeholder={`Message ${
                    activeChannel.type === 'DM'
                      ? getChannelDisplayName(activeChannel)
                      : `#${getChannelDisplayName(activeChannel)}`
                  }...`}
                  className="h-9 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none"
                />
                <Button type="submit" disabled={!draft.trim()} loading={sending}>
                  <Send className="h-3.5 w-3.5" /> Send
                </Button>
              </form>
            )}
          </>
        )}
      </section>

      {/* Create Channel Modal */}
      <Modal
        open={channelModalOpen}
        onClose={() => setChannelModalOpen(false)}
        title="Create channel"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setChannelErr('');
            createChannel.mutate({
              type: newChannel.type,
              name: newChannel.name.trim(),
              description: newChannel.description.trim(),
            });
          }}
          className="space-y-4"
        >
          {channelErr && <AlertBanner tone="danger" message={channelErr} />}
          <Select
            label="Channel visibility"
            value={newChannel.type}
            onChange={(e) => setNewChannel((c) => ({ ...c, type: e.target.value }))}
          >
            <option value="ORG_PUBLIC">Public workspace channel</option>
            <option value="ORG_PRIVATE">Private channel</option>
          </Select>
          <Input
            label="Channel name"
            required
            minLength={2}
            value={newChannel.name}
            onChange={(e) => setNewChannel((c) => ({ ...c, name: e.target.value }))}
            placeholder="engineering-updates"
          />
          <Input
            label="Description"
            value={newChannel.description}
            onChange={(e) => setNewChannel((c) => ({ ...c, description: e.target.value }))}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setChannelModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={createChannel.isPending}>
              Create channel
            </Button>
          </div>
        </form>
      </Modal>

      {/* Start DM Modal */}
      <Modal
        open={dmModalOpen}
        onClose={() => setDmModalOpen(false)}
        title="Direct message"
        description="Select a workspace member to message directly."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!dmUserId) return;
            createChannel.mutate({ type: 'DM', participantIds: [dmUserId] });
          }}
          className="space-y-4"
        >
          <Select
            label="Member"
            required
            value={dmUserId}
            onChange={(e) => setDmUserId(e.target.value)}
          >
            <option value="">Choose a member...</option>
            {members
              .filter((m) => String(m.userId?._id) !== String(currentUser?._id))
              .map((m) => (
                <option key={m.userId?._id} value={m.userId?._id}>
                  {m.userId?.name} ({m.userId?.email})
                </option>
              ))}
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDmModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!dmUserId} loading={createChannel.isPending}>
              Open conversation
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
