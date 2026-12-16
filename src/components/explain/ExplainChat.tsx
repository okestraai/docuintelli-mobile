// "Explain something" as a chat: what you share on the right, the plain-English read on the left, then follow-up questions.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, AppState, BackHandler, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  AlertTriangle, CalendarClock, CheckCircle2, Clock, FileText, FilePlus, History, ImagePlus, Inbox, Info, Link2, Lock, Paperclip, ScanText, Send, ShieldCheck, Sparkles, SquarePen, Trash2, Vault, X,
} from 'lucide-react-native';
import GradientIcon from '../ui/GradientIcon';
import AppHeader from '../ui/AppHeader';
import HeaderIconButton from '../ui/HeaderIconButton';
import LoadingSpinner from '../ui/LoadingSpinner';
import ChatMarkdown from '../chat/ChatMarkdown';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing, borderRadius } from '../../theme/spacing';
import {
  InputMode, NewReadInput, RedFlag, retryWhenBusy, ScreenRead, ScreenReaderConfig, ScreenReadFailure, addToScreenRead, askScreenRead, createScreenRead, deleteScreenRead,
  OFFLINE_WAITING, remindBeforeRenewal, getScreenRead, getScreenReaderConfig, newIdempotencyKey, pollDelayMs, saveScreenRead,
} from '../../lib/screenReadsApi';
import { PickedScreenshot, pickScreenshots, screenshotsToBase64 } from '../../lib/screenshotPicker';
import { PendingShare, ShareEntry, SharedFile, markShareExplainerSeen, markShareTipSeen, shareExplainerSeen, shareTipSeen } from '../../lib/shareIntake';
import ShareTip from './ShareTip';
import { askForNotifications } from '../../services/pushNotifications';
import { useShareQueue } from '../../lib/shareQueue';
import { useAppStore } from '../../store/appStore';
import DateField from '../ui/DateField';
import { humaniseDate, toIso } from '../../lib/dateInput';
import { pickExplainFile, readFileBase64, sharedImagesToScreenshots } from '../../lib/explainFiles';
import { ServerOcrCopy, mayUploadScreenshots, readShotsOnDevice } from '../../lib/screenshotText';
import { recognizeScreenText } from '../../../modules/screen-text';
import { moveToSharingApp } from '../../../modules/share-entry';
import { screenCaptureAvailable } from '../../../modules/screen-capture';

const SLOW_READ_MS = 8000;

const SEVERITY_STYLE: Record<RedFlag['severity'], { bg: string; border: string; text: string }> = {
  high: { bg: colors.error[50], border: colors.error[200], text: colors.error[700] },
  medium: { bg: colors.warning[50], border: colors.warning[200], text: colors.warning[700] },
  low: { bg: colors.info[50], border: colors.info[200], text: colors.info[700] },
};

/** What the person sent, kept on screen while the read is made. */
interface Sent {
  text?: string;
  url?: string;
  /** Safari's own page text, so the page needn't be fetched. */
  pageText?: string;
  shots?: PickedScreenshot[];
  file?: SharedFile;
  /** Each captured screen's text, read on the phone (Android screen capture). */
  captured?: string[];
  /** What the bubble shows for content with no text of its own, such as a capture. */
  label?: string;
  /** Set when it came from another app's share, text selection or a screen capture. */
  entry?: ShareEntry;
  /** A locked PDF's password, sent once with the file and never kept (P-8). */
  password?: string;
}

const MODE_ICON: Record<InputMode, (active: boolean) => React.ReactNode> = {
  text: (a) => <FileText size={14} color={a ? colors.white : colors.primary[700]} />,
  link: (a) => <Link2 size={14} color={a ? colors.white : colors.primary[700]} />,
  screenshots: (a) => <ImagePlus size={14} color={a ? colors.white : colors.primary[700]} />,
  file: (a) => <Paperclip size={14} color={a ? colors.white : colors.primary[700]} />,
};

/** A share from another app as a chat message. */
type SingleShare = Exclude<PendingShare, { kind: 'choice' }>;

async function sharedMessage(share: SingleShare, maxImages: number): Promise<Sent> {
  switch (share.kind) {
    case 'file':
      return { file: share.file, entry: share.entry };
    case 'images':
      return { shots: await sharedImagesToScreenshots(share.images.slice(0, maxImages)), entry: share.entry };
    case 'link':
      return { url: share.url, text: share.text, pageText: share.pageText, entry: share.entry };
    case 'capture':
      return { captured: share.pages, entry: share.entry };
    default:
      return { text: share.text, entry: share.entry };
  }
}

const capturedLabel = (copy: { message_label: string; message_label_one: string } | undefined, n: number) =>
  !copy ? '' : n === 1 ? copy.message_label_one : copy.message_label.replace('{n}', String(n));

const pickerImagesLabel = (copy: { images_label: string; image_label?: string }, n: number) =>
  n === 1 && copy.image_label ? copy.image_label : copy.images_label.replace('{n}', String(n));

// Asked each time, before any screenshot leaves the phone.
const askServerOcr = (copy: ServerOcrCopy) =>
  new Promise<boolean>((resolve) =>
    Alert.alert(copy.title, copy.message, [
      { text: copy.cancel_label, style: 'cancel', onPress: () => resolve(false) },
      { text: copy.allow_label, onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );

const isLockedPdf = (code: string) => code === 'SR_PDF_PASSWORD' || code === 'SR_PDF_PASSWORD_WRONG';

const failureMessage = (e: unknown) => (e instanceof ScreenReadFailure ? e.message : 'Something went wrong. Please try again.');
const needsUpgrade = (e: unknown) => e instanceof ScreenReadFailure && e.upgradeRequired;

export default function ExplainChat({ readId: initialId, shareId }: { readId?: string; shareId?: string }) {
  const [config, setConfig] = useState<ScreenReaderConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [readId, setReadId] = useState<string | undefined>(initialId);
  const [read, setRead] = useState<ScreenRead | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [shots, setShots] = useState<PickedScreenshot[]>([]);
  const [file, setFile] = useState<SharedFile | null>(null);
  // A first share waits here until the person has read the explainer.
  const [heldShare, setHeldShare] = useState<Sent | null>(null);
  const [shareChoice, setShareChoice] = useState<Extract<PendingShare, { kind: 'choice' }> | null>(null);
  const [mode, setMode] = useState<InputMode>('text');
  const inputRef = useRef<TextInput>(null);
  const [busy, setBusy] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [pendingAdd, setPendingAdd] = useState<Sent | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyNote, setBusyNote] = useState<string | null>(null);
  const [upgradeOffer, setUpgradeOffer] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reminderOpen, setReminderOpen] = useState(false);
  const [reminderDate, setReminderDate] = useState('');
  const [reminderSet, setReminderSet] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [pdfPassword, setPdfPassword] = useState('');
  const heldShareRef = useRef<string | null>(null);
  // Screenshots the person chose not to upload, so they can change their mind (P-15).
  const [declined, setDeclined] = useState<Sent | null>(null);
  useEffect(() => {
    const held = heldShareRef.current;
    if (!held || !read || read.status === 'processing' || (read.status === 'failed' && read.error && isLockedPdf(read.error.code))) return;
    heldShareRef.current = null;
    useShareQueue.getState().done(held);
  }, [read]);

  // A message sent while the phone was offline, resent once it is back online (N-1).
  const waitingRef = useRef<Sent | null>(null);
  const [offlineWait, setOfflineWait] = useState(false);
  const isOnline = useAppStore((s) => s.isOnline);
  const scrollRef = useRef<ScrollView>(null);
  const attempt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One key per message, kept if the same message is sent again so the server never makes two reads.
  const attemptKey = useRef<string | null>(null);

  useEffect(() => {
    getScreenReaderConfig()
      .then((c) => {
        setConfig(c);
        useShareQueue.getState().setRemovedCopy(c.copy.share_queue);
      })
      .catch((e) => setConfigError(failureMessage(e)));
  }, []);

  // Opened by a share on Android, Back returns to the app that shared rather than DocuIntelli's home (G-A3).
  const [fromShare, setFromShare] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!fromShare || Platform.OS !== 'android') return undefined;
      const sub = BackHandler.addEventListener('hardwareBackPress', moveToSharingApp);
      return () => sub.remove();
    }, [fromShare]),
  );

  // iOS puts new apps at the end of the share row, so a one-time tip shows how to pin DocuIntelli (I-1).
  const [showTip, setShowTip] = useState(false);
  useEffect(() => {
    if (Platform.OS !== 'ios' || initialId || shareId) return;
    shareTipSeen().then((seen) => setShowTip(!seen));
  }, [initialId, shareId]);
  const dismissTip = () => {
    setShowTip(false);
    markShareTipSeen();
  };

  // Shown instead of a read when a capture brought back no text.
  const [captureNotice, setCaptureNotice] = useState<string | null>(null);
  const canCapture = Platform.OS === 'android' && screenCaptureAvailable && Boolean(config?.capture_enabled && config.copy.capture);

  // The queued share this screen reads; it stays on disk until its read starts (A-5, A-13).
  const [queuedId, setQueuedId] = useState<string | null>(null);
  // sendFirst runs from a closure made before the state updates, so it reads the id from here.
  const queuedRef = useRef<string | null>(null);
  const queued = useShareQueue((s) => s.items);
  const waiting = useMemo(() => queued.filter((i) => i.id !== queuedId), [queued, queuedId]);

  useEffect(() => {
    if (!config || initialId || !shareId) return;
    let live = true;
    const queue = useShareQueue.getState();
    (queue.loaded ? Promise.resolve() : queue.load()).then(() => {
      const item = useShareQueue.getState().get(shareId);
      if (!live || !item) return;
      setFromShare(true);
      setQueuedId(item.id);
      queuedRef.current = item.id;
      if (!config.enabled) return;
      if (item.share.kind === 'choice') setShareChoice(item.share);
      else openShare(item.share);
    });
    return () => {
      live = false;
    };
    // openShare reads the latest state itself; this runs once per config.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, initialId, shareId]);

  // New shares wait behind this one instead of opening over it.
  useEffect(() => {
    if (!queuedId) return undefined;
    useShareQueue.getState().setActive(queuedId);
    return () => {
      if (useShareQueue.getState().activeId === queuedId) useShareQueue.getState().setActive(null);
    };
  }, [queuedId]);

  const readNext = () => {
    const next = waiting[0];
    if (next) router.replace({ pathname: '/explain/new', params: { share: next.id } });
  };

  const openShare = (share: SingleShare) => {
    if (!config) return;
    setShareChoice(null);
    if (share.kind === 'capture' && share.pages.length === 0) {
      // Every screen came back blank (the app blocks capture), so there is nothing to send.
      setCaptureNotice(share.blocked > 0 ? config.copy.capture?.blocked ?? null : config.copy.capture?.nothing ?? null);
      if (queuedRef.current) useShareQueue.getState().done(queuedRef.current);
      return;
    }
    Promise.all([sharedMessage(share, config.limits.max_images), shareExplainerSeen()]).then(([message, seen]) => {
      if (message.captured) {
        // The capture explainer was shown before the first capture, so it goes straight to reading.
        sendFirst({ ...message, label: capturedLabel(config.copy.capture, message.captured.length) });
        return;
      }
      if (message.shots) setMode('screenshots');
      else if (message.file) setMode('file');
      else if (message.url) setMode('link');
      if (seen || !config.copy.share_explainer) sendFirst(message);
      else setHeldShare(message);
    });
  };

  const load = useCallback(async () => {
    if (!readId) return;
    try {
      const next = await getScreenRead(readId);
      setRead(next);
      setSendError(null);
      if (next.status === 'processing') timer.current = setTimeout(load, pollDelayMs(attempt.current++));
    } catch (e) {
      setSendError(failureMessage(e));
    }
  }, [readId]);

  // Reloads on focus, so a read blocked by the quota opens by itself after an upgrade (Q-1).
  useFocusEffect(
    useCallback(() => {
      attempt.current = 0;
      load();
      return () => {
        if (timer.current) clearTimeout(timer.current);
      };
    }, [load]),
  );

  // A read still going after 8 seconds is the moment to offer a notification when it is ready (G-A7, N-2).
  useEffect(() => {
    if (read?.status !== 'processing') return undefined;
    const t = setTimeout(() => {
      askForNotifications('slow_read', config?.copy.notify_prompts?.slow_read).catch(() => undefined);
    }, SLOW_READ_MS);
    return () => clearTimeout(t);
  }, [read?.status, config]);

  useEffect(() => {
    if (read?.status !== 'processing') return;
    const last = (read.progress_steps?.length ?? 1) - 1;
    const t = setInterval(() => setStep((s) => Math.min(s + 1, last)), 2500);
    return () => clearInterval(t);
  }, [read?.status, read?.progress_steps?.length]);

  const scrollToEnd = () => setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);

  // The same file again with its password, as a new read; the locked attempt is left behind.
  const openLockedPdf = () => {
    if (!sent?.file || !pdfPassword) return;
    const retry: Sent = { ...sent, password: pdfPassword };
    startOver();
    setPdfPassword('');
    sendFirst(retry);
  };

  const startOver = () => {
    setReadId(undefined);
    setRead(null);
    setSent(null);
    setSendError(null);
    setActionError(null);
    setStep(0);
    attemptKey.current = null;
  };

  const toInput = async (message: Sent): Promise<NewReadInput> => {
    const source = message.entry ? { entry: message.entry } : undefined;
    if (message.file) {
      const data = await readFileBase64(message.file, config!.limits.max_file_bytes ?? config!.limits.max_request_bytes).catch(() => {
        throw new ScreenReadFailure("This file couldn't be opened. Share it again, or save it as a PDF and share that.", 'SR_FILE_UNREADABLE', 422);
      });
      if (data === null) throw new ScreenReadFailure('This file is too large to read. Share a shorter part, or the text.', 'SR_TOO_LARGE', 413);
      return { file: { name: message.file.name, data, password: message.password }, source };
    }
    if (message.captured) return { screenshot_texts: message.captured, source };
    const accepts = config!.accepts ?? [];
    if (!message.shots) {
      if (!message.url) return { text: message.text, source };
      const pageText = message.pageText && accepts.includes('page_text') ? message.pageText : undefined;
      return { url: message.url, text: message.text, page_text: pageText, source };
    }
    if (accepts.includes('screenshot_texts')) {
      const texts = await readShotsOnDevice(message.shots, recognizeScreenText);
      if (texts) return { screenshot_texts: texts, source };
      const ocr = config!.copy.server_ocr;
      if (!(await mayUploadScreenshots(ocr, config!.server_ocr_other_scripts, askServerOcr))) throw new ScreenReadFailure(ocr!.unreadable, 'SR_NO_TEXT_FOUND', 422);
    }
    const images = await screenshotsToBase64(message.shots, config!.limits.max_image_edge_px);
    const bytes = images.reduce((sum, b) => sum + b.length, 0);
    if (bytes > config!.limits.max_request_bytes) {
      const extra = Math.max(1, Math.ceil(message.shots.length * (1 - config!.limits.max_request_bytes / bytes)));
      throw new ScreenReadFailure(`These screenshots are too large to send together. Remove ${extra} and try again.`, 'SR_TOO_LARGE', 413);
    }
    return { images, source };
  };

  const sendFirst = async (shared?: Sent, afterOffline = false) => {
    if (!config || busy || (!shared && !draft.trim() && shots.length === 0 && !file)) return;
    const message: Sent = shared ?? (file ? { file } : shots.length ? { shots } : mode === 'link' ? { url: draft.trim() } : { text: draft.trim() });
    const { password: _password, ...shown } = message;
    setSent(shown);
    setSendError(null);
    setDeclined(null);
    setBusy(true);
    attemptKey.current ??= newIdempotencyKey();
    scrollToEnd();
    try {
      const input = await toInput(message);
      const key = attemptKey.current;
      const created = await retryWhenBusy(() => createScreenRead(afterOffline ? { ...input, notify_when_ready: true } : input, key), setBusyNote);
      setDraft('');
      setShots([]);
      setFile(null);
      attempt.current = 0;
      setStep(0);
      setReadId(created.id);
      // A shared file stays on the phone until its read settles, so a locked PDF can be sent again with its password.
      if (queuedRef.current && message.file) heldShareRef.current = queuedRef.current;
      else if (queuedRef.current) useShareQueue.getState().done(queuedRef.current);
    } catch (e) {
      // Only a phone that knows it is offline waits; an unreachable server gets the usual error and Try again.
      if (e instanceof ScreenReadFailure && e.code === 'OFFLINE' && !useAppStore.getState().isOnline) {
        waitingRef.current = message;
        setOfflineWait(true);
        setSendError(config.copy.offline_waiting ?? OFFLINE_WAITING);
      } else {
        setSendError(failureMessage(e));
      }
      setDeclined(e instanceof ScreenReadFailure && e.code === 'SR_NO_TEXT_FOUND' && message.shots ? message : null);
      setUpgradeOffer(needsUpgrade(e));
    } finally {
      setBusyNote(null);
      setBusy(false);
      scrollToEnd();
    }
  };

  const resendWaiting = () => {
    const message = waitingRef.current;
    if (!message || busy) return;
    waitingRef.current = null;
    setOfflineWait(false);
    sendFirst(message, true);
  };

  const cancelWaiting = () => {
    waitingRef.current = null;
    setOfflineWait(false);
    if (queuedRef.current) useShareQueue.getState().done(queuedRef.current);
    startOver();
  };

  useEffect(() => {
    if (offlineWait && isOnline) resendWaiting();
  });

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && waitingRef.current && useAppStore.getState().isOnline) resendWaiting();
    });
    return () => sub.remove();
  });

  const sendMore = async () => {
    if (!config || !read || busy || (!draft.trim() && shots.length === 0 && !file)) return;
    const message: Sent = file ? { file } : shots.length ? { shots } : { text: draft.trim() };
    setPendingAdd(message);
    setActionError(null);
    setBusy(true);
    attemptKey.current ??= newIdempotencyKey();
    scrollToEnd();
    try {
      const input = await toInput(message);
      const key = attemptKey.current;
      await retryWhenBusy(() => addToScreenRead(read.id, input, key), setBusyNote);
      attemptKey.current = null;
      setDraft('');
      setShots([]);
      setFile(null);
      setAdding(false);
      attempt.current = 0;
      setStep(0);
      await load();
    } catch (e) {
      setActionError(failureMessage(e));
      setUpgradeOffer(needsUpgrade(e));
    } finally {
      setBusyNote(null);
      setPendingAdd(null);
      setBusy(false);
      scrollToEnd();
    }
  };

  const startAdding = () => {
    setAdding(true);
    setActionError(null);
    attemptKey.current = null;
    scrollToEnd();
  };

  // Focus once the Add more chip has gone, or the keyboard closes again as it unmounts.
  useEffect(() => {
    if (!adding) return;
    const t = setTimeout(() => inputRef.current?.focus(), 300);
    return () => clearTimeout(t);
  }, [adding]);

  const cancelAdding = () => {
    setAdding(false);
    setShots([]);
    setDraft('');
  };

  const ask = async () => {
    const question = draft.trim();
    if (!read || !question || busy) return;
    setBusy(true);
    setPendingQuestion(question);
    setDraft('');
    setActionError(null);
    scrollToEnd();
    try {
      const entry = await askScreenRead(read.id, question);
      setRead({ ...read, questions: [...(read.questions ?? []), entry] });
    } catch (e) {
      setDraft(question);
      setActionError(failureMessage(e));
      setUpgradeOffer(needsUpgrade(e));
    } finally {
      setPendingQuestion(null);
      setBusy(false);
      scrollToEnd();
    }
  };

  const save = async () => {
    if (!read) return;
    setSaving(true);
    setActionError(null);
    try {
      const documentId = await saveScreenRead(read.id);
      setRead({ ...read, saved_document_id: documentId, expires_at: null });
      // The server's copy also updates what the read offers now that it is kept.
      await load().catch(() => undefined);
    } catch (e) {
      setActionError(failureMessage(e));
      setUpgradeOffer(needsUpgrade(e));
    } finally {
      setSaving(false);
    }
  };

  const setReminder = async () => {
    if (!read || !reminderDate || saving) return;
    setSaving(true);
    setActionError(null);
    try {
      const { document_id } = await remindBeforeRenewal(read.id, `Renewal: ${read.title ?? 'Explained document'}`.slice(0, 200), reminderDate);
      setRead({ ...read, saved_document_id: document_id, expires_at: null });
      setReminderSet(reminderDate);
      await load().catch(() => undefined);
      setReminderOpen(false);
      askForNotifications('reminder', config?.copy.notify_prompts?.reminder).catch(() => undefined);
    } catch (e) {
      setActionError(failureMessage(e));
      setUpgradeOffer(needsUpgrade(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!read) return;
    Alert.alert('Delete this read?', 'It will be removed from DocuIntelli now.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteScreenRead(read.id);
            if (heldShareRef.current) useShareQueue.getState().done(heldShareRef.current);
            heldShareRef.current = null;
            router.back();
          } catch (e) {
            setActionError(failureMessage(e));
            setUpgradeOffer(needsUpgrade(e));
          }
        },
      },
    ]);
  };

  const addScreenshots = async () => {
    if (!config) return;
    const room = config.limits.max_images - shots.length;
    if (room <= 0) return;
    const picked = await pickScreenshots(room);
    if (picked?.length) {
      setFile(null);
      setMode('screenshots');
      setShots((prev) => [...prev, ...picked].slice(0, config.limits.max_images));
    }
  };

  const acceptExplainer = () => {
    const message = heldShare;
    setHeldShare(null);
    markShareExplainerSeen();
    if (message) sendFirst(message);
  };

  const addFile = async () => {
    const picked = await pickExplainFile();
    if (!picked) return;
    setShots([]);
    setDraft('');
    setMode('file');
    setFile(picked);
  };

  const chooseMode = (next: InputMode) => {
    if (next === 'screenshots') {
      addScreenshots();
      return;
    }
    if (next === 'file') {
      addFile();
      return;
    }
    setFile(null);
    setShots([]);
    setMode(next);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const title = read?.status === 'ready' && read.title ? read.title : config?.copy.title ?? 'Explain something';
  const header = (
    <Stack.Screen
      options={{
        title,
        headerShown: true,
        ...(Platform.OS === 'ios' ? { header: AppHeader } : null),
        headerRight: () => (
          <View style={styles.headerActions}>
            <HeaderIconButton onPress={() => router.push('/explain/history')} accessibilityLabel="Your reads" testID="explain-history">
              <History size={20} color={colors.primary[700]} />
            </HeaderIconButton>
            {readId && (
              <HeaderIconButton onPress={() => router.replace('/explain/new')} accessibilityLabel="New read">
                <SquarePen size={20} color={colors.primary[700]} />
              </HeaderIconButton>
            )}
          </View>
        ),
      }}
    />
  );

  if (configError || (config && !config.enabled)) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center}>
          <Text style={styles.centerText}>{configError ?? (queuedId && config?.copy.unavailable) ?? "Explain isn't available right now."}</Text>
        </View>
      </SafeAreaView>
    );
  }
  if (!config || (initialId && !read && !sendError)) {
    return (
      <>
        {header}
        <LoadingSpinner fullScreen />
      </>
    );
  }

  const composing = !readId;
  const asking = read?.status === 'ready';
  const showComposer = composing || asking || read?.status === 'processing';
  const takingContent = composing || (asking && adding);
  const canSend = !busy && (takingContent ? draft.trim().length > 0 || shots.length > 0 || !!file : asking && draft.trim().length > 0);

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {header}
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 100 : 0}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.thread} keyboardShouldPersistTaps="handled" onContentSizeChange={scrollToEnd} testID="explain-thread">
          <AssistantBubble>
            <Text style={styles.assistantText}>{config.copy.subtitle}</Text>
            <View style={styles.privacy}>
              <ShieldCheck size={14} color={colors.primary[700]} />
              <Text style={styles.privacyText}>{config.copy.privacy_note}</Text>
            </View>
            {composing && config.copy.quota_text && <Text style={styles.quota} testID="explain-quota">{config.copy.quota_text}</Text>}
            {composing && !sent && !heldShare && !shareChoice && (config.copy.input_modes ?? []).length > 0 && (
              <View style={styles.modes}>
                {config.copy.input_modes!.map((m) => {
                  const active = m.id === mode;
                  return (
                    <TouchableOpacity
                      key={m.id}
                      style={[styles.mode, active && styles.modeActive]}
                      onPress={() => chooseMode(m.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      testID={`explain-mode-${m.id}`}
                    >
                      {MODE_ICON[m.id]?.(active)}
                      <Text style={[styles.modeText, active && styles.modeTextActive]}>{m.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </AssistantBubble>

          {showTip && composing && !sent && config.copy.share_tip && <ShareTip tip={config.copy.share_tip} onDismiss={dismissTip} />}

          {canCapture && composing && !sent && !heldShare && !shareChoice && !fromShare && (
            <AssistantBubble>
              <TouchableOpacity style={[styles.mode, styles.captureButton]} onPress={() => router.push('/explain/capture')} accessibilityRole="button" testID="explain-capture">
                <ScanText size={14} color={colors.primary[700]} />
                <Text style={styles.modeText}>{config.copy.capture!.start_label}</Text>
              </TouchableOpacity>
              <Text style={styles.captureHint}>{config.copy.capture!.start_hint}</Text>
            </AssistantBubble>
          )}

          {captureNotice && (
            <AssistantBubble>
              <Text style={styles.assistantText} testID="explain-capture-notice">{captureNotice}</Text>
            </AssistantBubble>
          )}

          {shareChoice && config.copy.share_picker && (
            <AssistantBubble>
              <Text style={styles.explainerTitle}>{config.copy.share_picker.title}</Text>
              <View style={styles.choiceList}>
                {shareChoice.options.map((option, i) => (
                  <TouchableOpacity key={i} style={styles.mode} onPress={() => openShare(option)} accessibilityRole="button" testID={`explain-share-choice-${i}`}>
                    {option.kind === 'file' ? <Paperclip size={14} color={colors.primary[700]} /> : <ImagePlus size={14} color={colors.primary[700]} />}
                    <Text style={styles.modeText} numberOfLines={1}>
                      {option.kind === 'file' ? option.file.name : pickerImagesLabel(config.copy.share_picker!, option.images.length)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </AssistantBubble>
          )}

          {heldShare && config.copy.share_explainer && (
            <>
              <UserMessage sent={heldShare} read={null} />
              <AssistantBubble>
                <Text style={styles.explainerTitle}>{config.copy.share_explainer.title}</Text>
                {config.copy.share_explainer.points.map((point) => (
                  <View key={point} style={styles.explainerRow}>
                    <ShieldCheck size={14} color={colors.primary[700]} />
                    <Text style={styles.explainerText}>{point}</Text>
                  </View>
                ))}
                <View style={styles.modes}>
                  <TouchableOpacity style={[styles.mode, styles.modeActive]} onPress={acceptExplainer} accessibilityRole="button" testID="explain-share-continue">
                    <Text style={[styles.modeText, styles.modeTextActive]}>{config.copy.share_explainer.continue_label}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.mode} onPress={() => setHeldShare(null)} accessibilityRole="button" testID="explain-share-cancel">
                    <Text style={styles.modeText}>{config.copy.share_explainer.cancel_label}</Text>
                  </TouchableOpacity>
                </View>
              </AssistantBubble>
            </>
          )}

          {(sent || read) && <UserMessage sent={sent} read={read} />}
          {(read?.added ?? []).map((part, i) => (
            <UserBubble key={`added-${i}`}>
              <Text style={styles.userText}>{part.label}</Text>
            </UserBubble>
          ))}

          {composing && busy && <Typing />}
          {busyNote && (
            <AssistantBubble>
              <Text style={styles.assistantText} testID="explain-busy">{busyNote}</Text>
            </AssistantBubble>
          )}
          {sendError && (
            <AssistantBubble tone="error">
              <Text style={styles.errorText} testID="explain-error">{sendError}</Text>
              {declined && !busy && (
                <View style={styles.chips}>
                  <Chip label="Try again" onPress={() => sendFirst(declined)} primary />
                </View>
              )}
              {offlineWait && (
                <View style={styles.chips}>
                  <Chip label="Cancel" onPress={cancelWaiting} />
                </View>
              )}
              {upgradeOffer && (
                <View style={styles.chips}>
                  <Chip label="Upgrade" onPress={() => router.push('/billing')} primary />
                </View>
              )}
            </AssistantBubble>
          )}

          {read?.status === 'processing' && (
            <AssistantBubble>
              {(read.progress_steps ?? ['Reading']).map((label, i) => (
                <View key={label} style={styles.stepRow}>
                  {i < step ? <CheckCircle2 size={16} color={colors.primary[600]} /> : i === step ? <LoadingSpinner size="small" /> : <View style={styles.stepDot} />}
                  <Text style={[styles.stepText, i === step && styles.stepTextActive]}>{label}…</Text>
                </View>
              ))}
              <Text style={styles.hint}>You can leave; it keeps working and shows up in Recent reads.</Text>
            </AssistantBubble>
          )}

          {read?.status === 'failed' && read.error && isLockedPdf(read.error.code) && sent?.file && config.copy.pdf_password && (
            <AssistantBubble>
              <View style={styles.teaserRow}>
                <Lock size={16} color={colors.warning[700]} />
                <Text style={styles.teaser}>{config.copy.pdf_password.title}</Text>
              </View>
              <Text style={styles.assistantText}>{read.error.code === 'SR_PDF_PASSWORD_WRONG' ? read.error.message : config.copy.pdf_password.hint}</Text>
              <View style={[styles.inputWrap, styles.passwordWrap]}>
                <TextInput
                  style={styles.input}
                  value={pdfPassword}
                  onChangeText={setPdfPassword}
                  placeholder={config.copy.pdf_password.placeholder}
                  placeholderTextColor={colors.slate[400]}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="password"
                  onSubmitEditing={openLockedPdf}
                  testID="explain-pdf-password"
                />
              </View>
              <View style={styles.chips}>
                <Chip label={config.copy.pdf_password.submit_label} onPress={openLockedPdf} primary />
                <Chip label="Delete" icon={<Trash2 size={14} color={colors.slate[700]} />} onPress={remove} />
              </View>
            </AssistantBubble>
          )}

          {read?.status === 'failed' && read.error && !(isLockedPdf(read.error.code) && sent?.file && config.copy.pdf_password) && (
            <AssistantBubble tone="error">
              <Text style={styles.errorText}>{read.error.message}</Text>
              <View style={styles.chips}>
                {read.error.retryable ? <Chip label="Try again" onPress={startOver} primary /> : <Chip label="Try another way" onPress={startOver} primary />}
                <Chip label="Delete" icon={<Trash2 size={14} color={colors.slate[700]} />} onPress={remove} />
              </View>
            </AssistantBubble>
          )}

          {read?.status === 'blocked' && read.error && (
            <AssistantBubble>
              <View style={styles.teaserRow}>
                <Lock size={16} color={colors.warning[700]} />
                {read.error.details?.teaser && <Text style={styles.teaser}>{read.error.details.teaser.message}</Text>}
              </View>
              <Text style={styles.assistantText}>{read.error.message}</Text>
              <View style={styles.chips}>
                <Chip label="Upgrade" onPress={() => router.push('/billing')} primary />
                <Chip label="Not now" onPress={() => router.back()} />
              </View>
            </AssistantBubble>
          )}

          {read?.status === 'ready' && (
            <>
              <ResultBubble read={read} />
              <View style={styles.actionsRow}>
                {read.saved_document_id ? (
                  <Chip label="Open in Vault" icon={<Vault size={14} color={colors.white} />} onPress={() => router.push(`/document/${read.saved_document_id}`)} primary />
                ) : (
                  <Chip label={saving ? 'Saving…' : 'Save to Vault'} icon={<Vault size={14} color={colors.white} />} onPress={save} primary disabled={saving} />
                )}
                {config.copy.reminder && !reminderSet && !reminderOpen && (
                  <Chip label={config.copy.reminder.label} icon={<CalendarClock size={14} color={colors.slate[700]} />} onPress={() => setReminderOpen(true)} />
                )}
                {read.add_more?.allowed && !adding && (
                  <Chip label={config.copy.add_more_label ?? 'Add more'} icon={<FilePlus size={14} color={colors.slate[700]} />} onPress={startAdding} />
                )}
                <Chip label="Delete" icon={<Trash2 size={14} color={colors.slate[700]} />} onPress={remove} />
              </View>
              {config.copy.reminder && reminderOpen && (
                <AssistantBubble>
                  <DateField label={config.copy.reminder.date_label} value={reminderDate} onChange={setReminderDate} minDate={toIso(new Date())} />
                  <Text style={styles.hint}>{config.copy.reminder.hint}</Text>
                  <View style={styles.chips}>
                    <Chip label={saving ? 'Saving…' : config.copy.reminder.submit_label} onPress={setReminder} primary disabled={!reminderDate || saving} />
                    <Chip label="Cancel" onPress={() => setReminderOpen(false)} />
                  </View>
                </AssistantBubble>
              )}
              {config.copy.reminder && reminderSet && (
                <AssistantBubble>
                  <Text style={styles.assistantText} testID="explain-reminder-set">{config.copy.reminder.done.replace('{date}', humaniseDate(reminderSet))}</Text>
                </AssistantBubble>
              )}
              {read.keep_text && (
                <View style={[styles.keep, read.saved_document_id ? styles.keepSaved : null]} testID="explain-keep">
                  {read.saved_document_id ? <Vault size={12} color={colors.primary[700]} /> : <Clock size={12} color={colors.slate[500]} />}
                  <Text style={[styles.keepText, read.saved_document_id ? styles.keepTextSaved : null]}>{read.keep_text}</Text>
                </View>
              )}
              {read.add_error && (
                <AssistantBubble tone="error">
                  <Text style={styles.errorText}>{read.add_error.message}</Text>
                </AssistantBubble>
              )}
              {(read.questions ?? []).map((q, i) => (
                <React.Fragment key={i}>
                  <UserBubble>
                    <Text style={styles.userText}>{q.question}</Text>
                  </UserBubble>
                  <AssistantBubble>
                    <ChatMarkdown content={q.answer} />
                  </AssistantBubble>
                </React.Fragment>
              ))}
              {pendingQuestion && (
                <>
                  <UserBubble>
                    <Text style={styles.userText}>{pendingQuestion}</Text>
                  </UserBubble>
                  <Typing />
                </>
              )}
              {adding && (
                <AssistantBubble>
                  <Text style={styles.assistantText}>{config.copy.add_more_hint}</Text>
                  <View style={styles.chips}>
                    <Chip label="Cancel" onPress={cancelAdding} />
                  </View>
                </AssistantBubble>
              )}
              {pendingAdd && <UserMessage sent={pendingAdd} read={null} />}
              {pendingAdd && <Typing />}
              {actionError && (
                <AssistantBubble tone="error">
                  <Text style={styles.errorText}>{actionError}</Text>
                  {upgradeOffer && (
                    <View style={styles.chips}>
                      <Chip label="Upgrade" onPress={() => router.push('/billing')} primary />
                      <Chip label="Keep as a read" onPress={() => setActionError(null)} />
                    </View>
                  )}
                </AssistantBubble>
              )}
              <Text style={styles.disclaimer}>{read.disclaimer}</Text>
            </>
          )}
        </ScrollView>

        {waiting.length > 0 && config.copy.share_queue && (
          <View style={styles.waiting} testID="explain-waiting">
            <Inbox size={16} color={colors.primary[700]} />
            <Text style={styles.waitingText}>
              {waiting.length === 1 ? config.copy.share_queue.waiting_one : config.copy.share_queue.waiting.replace('{n}', String(waiting.length))}
            </Text>
            <TouchableOpacity onPress={readNext} disabled={busy} accessibilityRole="button" testID="explain-read-next">
              <Text style={styles.waitingAction}>{config.copy.share_queue.next_label}</Text>
            </TouchableOpacity>
          </View>
        )}

        {showComposer && (
          <View style={styles.composer}>
            {takingContent && file && (
              <View style={styles.fileChip} testID="explain-file">
                <FileText size={16} color={colors.primary[700]} />
                <Text style={styles.fileChipText} numberOfLines={1}>{file.name}</Text>
                <TouchableOpacity onPress={() => setFile(null)} accessibilityLabel={`Remove ${file.name}`} hitSlop={8}>
                  <X size={14} color={colors.slate[500]} />
                </TouchableOpacity>
              </View>
            )}
            {takingContent && shots.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbs}>
                {shots.map((s, i) => (
                  <View key={`${s.uri}-${i}`} style={styles.thumb}>
                    <Image source={{ uri: s.uri }} style={styles.thumbImage} />
                    <TouchableOpacity style={styles.thumbRemove} onPress={() => setShots((prev) => prev.filter((_, j) => j !== i))} accessibilityLabel={`Remove screenshot ${i + 1}`}>
                      <X size={10} color={colors.white} />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
            <View style={styles.inputRow}>
              {takingContent && (
                <TouchableOpacity
                  style={styles.attach}
                  onPress={addScreenshots}
                  disabled={busy || shots.length >= config.limits.max_images}
                  accessibilityLabel="Add screenshots"
                  testID="explain-attach"
                >
                  <ImagePlus size={20} color={colors.primary[700]} />
                </TouchableOpacity>
              )}
              <View style={styles.inputWrap}>
                <TextInput
                  ref={inputRef}
                  style={styles.input}
                  value={draft}
                  onChangeText={setDraft}
                  placeholder={
                    read?.status === 'processing'
                      ? 'Reading…'
                      : adding && asking
                        ? config.copy.add_more_placeholder ?? 'Paste the rest of the same document'
                        : composing
                        ? config.copy.input_modes?.find((m) => m.id === mode)?.placeholder ?? config.copy.placeholder ?? 'Paste text or a link'
                        : config.copy.question_placeholder ?? 'Ask about it'
                  }
                  placeholderTextColor={colors.slate[400]}
                  multiline={!(composing && mode === 'link')}
                  keyboardType={composing && mode === 'link' ? 'url' : 'default'}
                  autoCorrect={!(composing && mode === 'link')}
                  editable={!busy && read?.status !== 'processing' && shots.length === 0 && !file}
                  maxLength={takingContent ? config.limits.max_text_chars : config.limits.max_question_chars}
                  autoCapitalize={composing && mode === 'link' ? 'none' : 'sentences'}
                  testID="explain-input"
                />
              </View>
              <TouchableOpacity onPress={composing ? () => sendFirst() : adding ? sendMore : ask} disabled={!canSend} accessibilityLabel={composing ? 'Explain' : adding ? 'Add to this read' : 'Ask'} testID="explain-send">
                <LinearGradient
                  colors={canSend ? [...colors.gradient.primary] : [colors.slate[200], colors.slate[200]]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.send}
                >
                  {busy ? <LoadingSpinner size="small" color={colors.white} /> : <Send size={18} color={canSend ? colors.white : colors.slate[400]} />}
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function AssistantBubble({ children, tone }: { children: React.ReactNode; tone?: 'error' }) {
  return (
    <View style={styles.assistantWrap}>
      <GradientIcon size={28}>
        <Sparkles size={14} color={colors.white} />
      </GradientIcon>
      <View style={[styles.assistantBubble, tone === 'error' && styles.assistantError]}>{children}</View>
    </View>
  );
}

function UserBubble({ children }: { children: React.ReactNode }) {
  return (
    <View style={styles.userWrap}>
      <LinearGradient colors={[...colors.gradient.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.userBubble}>
        {children}
      </LinearGradient>
    </View>
  );
}

/** The person's own message: what they just sent, or the API's label for a read reopened later. */
function UserMessage({ sent, read }: { sent: Sent | null; read: ScreenRead | null }) {
  if (sent?.file) {
    return (
      <UserBubble>
        <View style={styles.sentFile}>
          <FileText size={16} color={colors.white} />
          <Text style={styles.userText} numberOfLines={2}>{sent.file.name}</Text>
        </View>
      </UserBubble>
    );
  }
  if (sent?.shots?.length) {
    return (
      <View style={styles.userWrap}>
        <View style={styles.sentShots}>
          {sent.shots.slice(0, 6).map((s, i) => (
            <Image key={`${s.uri}-${i}`} source={{ uri: s.uri }} style={styles.sentShot} />
          ))}
        </View>
      </View>
    );
  }
  return (
    <UserBubble>
      <Text style={styles.userText} numberOfLines={8}>{sent?.label ?? sent?.text ?? sent?.url ?? read?.source.label ?? ''}</Text>
    </UserBubble>
  );
}

function Typing() {
  return (
    <AssistantBubble>
      <View style={styles.typing}>
        <LoadingSpinner size="small" />
      </View>
    </AssistantBubble>
  );
}

function Chip({ label, onPress, icon, primary, disabled }: { label: string; onPress: () => void; icon?: React.ReactNode; primary?: boolean; disabled?: boolean }) {
  return (
    <TouchableOpacity style={[styles.chip, primary && styles.chipPrimary, disabled && { opacity: 0.6 }]} onPress={onPress} disabled={disabled} accessibilityRole="button">
      {icon}
      <Text style={[styles.chipText, primary && styles.chipTextPrimary]}>{label}</Text>
    </TouchableOpacity>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function ResultBubble({ read }: { read: ScreenRead }) {
  const minutesSaved = Math.round((read.reading_time_saved_sec ?? 0) / 60);
  const flags = read.red_flags ?? [];
  return (
    <AssistantBubble>
      <View testID="explain-ready">
        {(read.banners ?? []).map((b) => (
          <View key={b.code} style={styles.banner}>
            <Info size={14} color={colors.info[700]} />
            <Text style={styles.bannerText}>{b.message}</Text>
          </View>
        ))}
        <Text style={styles.kind}>{read.doc_kind_label ?? read.doc_kind}</Text>
        <Text style={styles.assistantText}>{read.summary}</Text>
        {minutesSaved > 0 && <Text style={styles.hint}>About {minutesSaved} min of reading saved</Text>}

        {flags.length > 0 && (
          <Section title={`Red flags (${flags.length})`}>
            {flags.map((f, i) => {
              const s = SEVERITY_STYLE[f.severity];
              return (
                <View key={i} style={[styles.flag, { backgroundColor: s.bg, borderColor: s.border }]} testID="explain-red-flag">
                  <View style={styles.flagHeader}>
                    <AlertTriangle size={14} color={s.text} />
                    <Text style={[styles.flagTitle, { color: s.text }]}>{f.category_label}</Text>
                    <Text style={[styles.flagSeverity, { color: s.text }]}>{f.severity.toUpperCase()}</Text>
                  </View>
                  <Text style={styles.flagQuote}>“{f.clause_quote}”</Text>
                  <Text style={styles.flagWhy}>{f.why_it_matters}</Text>
                </View>
              );
            })}
          </Section>
        )}

        {(read.key_points ?? []).length > 0 && (
          <Section title={"What you're agreeing to"}>
            {read.key_points!.map((p, i) => (
              <Text key={i} style={styles.point}>• {p}</Text>
            ))}
          </Section>
        )}

        {(read.obligations ?? []).length > 0 && (
          <Section title="Key dates and money">
            {read.obligations!.map((o, i) => (
              <View key={i} style={styles.obligation}>
                <CalendarClock size={14} color={colors.primary[700]} />
                <Text style={styles.point}>
                  {o.what}
                  {o.when ? ` · ${o.when}` : ''}
                  {o.amount ? ` · ${o.amount}` : ''}
                </Text>
              </View>
            ))}
          </Section>
        )}

        {(read.opt_outs ?? []).length > 0 && (
          <Section title="How to opt out or cancel">
            {read.opt_outs!.map((o, i) => (
              <Text key={i} style={styles.point}>• {o}</Text>
            ))}
          </Section>
        )}
      </View>
    </AssistantBubble>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  flex: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing['2xl'] },
  centerText: { fontSize: typography.fontSize.base, color: colors.slate[700], textAlign: 'center' },
  thread: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },

  assistantWrap: { alignSelf: 'flex-start', maxWidth: '92%', flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  assistantBubble: {
    flexShrink: 1, backgroundColor: colors.white, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderRadius: borderRadius.xl, borderTopLeftRadius: 4, borderWidth: 1, borderColor: colors.slate[200],
    shadowColor: colors.black, shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1,
  },
  assistantError: { borderColor: colors.error[200], backgroundColor: colors.error[50] },
  assistantText: { fontSize: typography.fontSize.base, color: colors.slate[800], lineHeight: 22 },
  errorText: { fontSize: typography.fontSize.base, color: colors.error[700], lineHeight: 22 },

  userWrap: { alignSelf: 'flex-end', maxWidth: '82%' },
  userBubble: { paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: borderRadius.xl, borderBottomRightRadius: 4 },
  userText: { fontSize: typography.fontSize.base, color: colors.white, lineHeight: 22 },
  sentShots: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 },
  sentFile: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 },
  sentShot: { width: 64, height: 112, borderRadius: borderRadius.md, backgroundColor: colors.slate[200] },

  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  keep: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginLeft: 36, backgroundColor: colors.slate[100], borderRadius: borderRadius.full, paddingHorizontal: 8, paddingVertical: 3 },
  keepSaved: { backgroundColor: colors.primary[50] },
  keepText: { fontSize: 12, color: colors.slate[600] },
  keepTextSaved: { color: colors.primary[700] },
  modes: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  mode: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.primary[200], backgroundColor: colors.primary[50],
  },
  modeActive: { backgroundColor: colors.primary[600], borderColor: colors.primary[600] },
  modeText: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  captureButton: { alignSelf: 'flex-start' },
  captureHint: { marginTop: spacing.xs, fontSize: typography.fontSize.xs, color: colors.slate[500] },
  modeTextActive: { color: colors.white },
  choiceList: { gap: spacing.sm, alignItems: 'flex-start' },
  waiting: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.lg, backgroundColor: colors.primary[50],
  },
  waitingText: { flex: 1, fontSize: typography.fontSize.sm, color: colors.slate[700] },
  waitingAction: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  explainerTitle: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.slate[900], marginBottom: spacing.sm },
  explainerRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: 4 },
  explainerText: { flex: 1, fontSize: typography.fontSize.sm, color: colors.slate[700], lineHeight: 19 },
  privacy: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginTop: spacing.sm },
  privacyText: { flex: 1, fontSize: typography.fontSize.xs, color: colors.slate[500], lineHeight: 17 },
  quota: { fontSize: typography.fontSize.xs, color: colors.primary[700], fontWeight: typography.fontWeight.semibold, marginTop: spacing.sm },
  hint: { fontSize: typography.fontSize.xs, color: colors.slate[500], marginTop: spacing.sm },
  typing: { paddingVertical: 2, alignItems: 'flex-start' },

  stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 3 },
  stepDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.slate[300] },
  stepText: { fontSize: typography.fontSize.sm, color: colors.slate[500] },
  stepTextActive: { color: colors.slate[900], fontWeight: typography.fontWeight.semibold },

  teaserRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', marginBottom: spacing.xs },
  teaser: { flex: 1, fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.bold, color: colors.slate[900] },

  banner: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', backgroundColor: colors.info[50], borderRadius: borderRadius.md, padding: spacing.sm, marginBottom: spacing.sm },
  bannerText: { flex: 1, color: colors.info[800], fontSize: typography.fontSize.xs, lineHeight: 17 },
  kind: { fontSize: 11, fontWeight: typography.fontWeight.bold, color: colors.primary[700], textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: spacing.xs },
  section: { marginTop: spacing.lg },
  sectionTitle: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.bold, color: colors.slate[900], marginBottom: spacing.sm },
  flag: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.sm },
  flagHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.xs },
  flagTitle: { flex: 1, fontWeight: typography.fontWeight.semibold, fontSize: typography.fontSize.sm },
  flagSeverity: { fontSize: 10, fontWeight: typography.fontWeight.bold, letterSpacing: 0.6 },
  flagQuote: { fontStyle: 'italic', color: colors.slate[800], fontSize: typography.fontSize.sm, lineHeight: 20, marginBottom: spacing.xs },
  flagWhy: { color: colors.slate[700], fontSize: typography.fontSize.sm, lineHeight: 20 },
  point: { flex: 1, color: colors.slate[800], fontSize: typography.fontSize.sm, lineHeight: 21, marginBottom: spacing.xs },
  obligation: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },

  actionsRow: { flexDirection: 'row', gap: spacing.sm, paddingLeft: 36, flexWrap: 'wrap' },
  chips: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.slate[300], backgroundColor: colors.white,
  },
  chipPrimary: { backgroundColor: colors.primary[600], borderColor: colors.primary[600] },
  chipText: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.slate[700] },
  chipTextPrimary: { color: colors.white },
  disclaimer: { fontSize: 11, color: colors.slate[400], textAlign: 'center', marginTop: spacing.sm },

  composer: { backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.slate[100], paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md },
  thumbs: { gap: spacing.sm, paddingBottom: spacing.sm },
  fileChip: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start', maxWidth: '100%',
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.sm,
    borderRadius: borderRadius.lg, backgroundColor: colors.primary[50], borderWidth: 1, borderColor: colors.primary[200],
  },
  fileChipText: { fontSize: typography.fontSize.sm, color: colors.slate[800], flexShrink: 1 },
  thumb: { width: 48, height: 84, borderRadius: borderRadius.sm, overflow: 'hidden', backgroundColor: colors.slate[200] },
  thumbImage: { width: '100%', height: '100%' },
  thumbRemove: { position: 'absolute', top: 3, right: 3, width: 16, height: 16, borderRadius: 8, backgroundColor: 'rgba(15,23,42,0.7)', alignItems: 'center', justifyContent: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  attach: { width: 42, height: 42, borderRadius: borderRadius.xl, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary[50] },
  passwordWrap: { flex: 0, marginTop: spacing.sm },
  inputWrap: { flex: 1, backgroundColor: colors.slate[50], borderRadius: borderRadius.xl, borderWidth: 1, borderColor: colors.slate[200] },
  input: {
    paddingHorizontal: spacing.lg, paddingTop: Platform.OS === 'ios' ? spacing.md : spacing.sm, paddingBottom: Platform.OS === 'ios' ? spacing.md : spacing.sm,
    fontSize: typography.fontSize.base, color: colors.slate[900], maxHeight: 140, minHeight: 42,
  },
  send: { width: 42, height: 42, borderRadius: borderRadius.xl, alignItems: 'center', justifyContent: 'center' },
});
