import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronRight, Clock, FileText, Folder, Lock, X } from 'lucide-react-native';
import {
  agreeToShare,
  browseSharedFolder,
  type ShareAgreement,
  type SharedFolderContents,
  type SharedVaultItem,
} from '../../lib/businessSharedApi';
import Card from '../ui/Card';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing } from '../../theme/spacing';
import { SharedVaultViewer, type SharedFileRef } from './SharedVaultViewer';
import { useSharePresence } from './useSharePresence';

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/**
 * Folders and files a firm shared with me from its DocuIntelli Business vault (business DECISIONS
 * D9) — the list at the top of "From your firms". `openShareId` opens one straight away (after an
 * emailed share link was accepted).
 */
export function SharedVaultSection({
  items,
  openShareId,
  onOpened,
}: {
  items: SharedVaultItem[];
  openShareId?: string | null;
  onOpened?: () => void;
}) {
  const [open, setOpen] = useState<SharedVaultItem | null>(null);
  // A view-only share waits here until its recipient ticks the agreement (business DECISIONS D9 addendum).
  const [asking, setAsking] = useState<SharedVaultItem | null>(null);
  const [agreedIds, setAgreedIds] = useState<Set<string>>(new Set());
  const choose = useCallback(
    (item: SharedVaultItem) => (item.agreement && !agreedIds.has(item.shareId) ? setAsking(item) : setOpen(item)),
    [agreedIds],
  );
  async function agreeAndOpen(item: SharedVaultItem) {
    await agreeToShare(item.shareId, item.agreement!.version);
    setAgreedIds((s) => new Set(s).add(item.shareId));
    setAsking(null);
    setOpen(item);
  }
  useEffect(() => {
    if (!openShareId) return;
    const found = items.find((i) => i.shareId === openShareId);
    if (found) choose(found);
    onOpened?.();
  }, [openShareId, items, onOpened, choose]);

  if (items.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>SHARED WITH YOU</Text>
      {items.map((item) => (
        <Card key={item.shareId} style={styles.card}>
          <TouchableOpacity onPress={() => choose(item)} style={styles.row} activeOpacity={0.7}>
            {item.kind === 'folder' ? (
              <Folder size={20} color={colors.warning[500]} />
            ) : (
              <FileText size={20} color={colors.primary[600]} />
            )}
            <View style={styles.info}>
              <Text style={styles.title} numberOfLines={1}>{item.name}</Text>
              <Text style={styles.sub} numberOfLines={1}>
                From {item.firmName} · {item.canDownload ? 'Full access' : 'View only'}
                {item.expiresAt ? ` · until ${day(item.expiresAt)}` : ''}
              </Text>
            </View>
            {!item.canDownload && <Lock size={14} color={colors.slate[400]} />}
            {item.expiresAt && <Clock size={14} color={colors.slate[400]} />}
            <ChevronRight size={18} color={colors.slate[400]} />
          </TouchableOpacity>
        </Card>
      ))}

      {open?.kind === 'document' && open.documentId && open.viewAs && (
        <SharedVaultViewer
          shareId={open.shareId}
          file={{ documentId: open.documentId, name: open.name, viewAs: open.viewAs }}
          firmName={open.firmName}
          canDownload={open.canDownload}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.kind === 'folder' && <SharedFolderBrowser item={open} onClose={() => setOpen(null)} />}
      {asking?.agreement && (
        <AgreementSheet
          firmName={asking.firmName}
          itemName={asking.name}
          agreement={asking.agreement}
          onAgree={() => agreeAndOpen(asking)}
          onCancel={() => setAsking(null)}
        />
      )}
    </View>
  );
}

/** The view-only agreement: tick, then "Agree and open". The server refuses to open the share until this is recorded. */
function AgreementSheet({
  firmName,
  itemName,
  agreement,
  onAgree,
  onCancel,
}: {
  firmName: string;
  itemName: string;
  agreement: ShareAgreement;
  onAgree: () => Promise<void>;
  onCancel: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAgree();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record your agreement. Please try again.');
      setBusy(false);
    }
  };
  return (
    <Modal transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={styles.sheetTitle}>Before you open this</Text>
          <Text style={styles.sheetBody}>
            {firmName} shared “{itemName}” with you as view only.
          </Text>
          <TouchableOpacity
            accessibilityRole="checkbox"
            accessibilityState={{ checked }}
            onPress={() => setChecked((c) => !c)}
            style={styles.agreeRow}
            activeOpacity={0.7}
          >
            <View style={[styles.box, checked && styles.boxOn]}>{checked && <Text style={styles.tick}>✓</Text>}</View>
            <Text style={styles.agreeText}>{agreement.text}</Text>
          </TouchableOpacity>
          {error && <Text style={styles.error}>{error}</Text>}
          <View style={styles.actions}>
            <TouchableOpacity onPress={onCancel} disabled={busy} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={agree}
              disabled={!checked || busy}
              style={[styles.agreeBtn, (!checked || busy) && styles.agreeBtnOff]}
              accessibilityLabel="Agree and open"
            >
              {busy ? <ActivityIndicator size="small" color="#fff" /> : <Text style={styles.agreeBtnText}>Agree and open</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Inside a shared folder: breadcrumb, subfolders and files. */
function SharedFolderBrowser({ item, onClose }: { item: SharedVaultItem; onClose: () => void }) {
  const [folderId, setFolderId] = useState<string | undefined>(undefined);
  const [data, setData] = useState<SharedFolderContents | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<SharedFileRef | null>(null);
  // Re-read the folder (and with it the CURRENT permission) each time a file is opened, so a firm's
  // change — e.g. view only → full access — shows without reopening the folder (same as the website).
  const [reloadKey, setReloadKey] = useState(0);
  // One heartbeat for the whole share: the open file while viewing one, otherwise the folder.
  useSharePresence(item.shareId, file ? { documentId: file.documentId } : { folderId: folderId ?? data?.path[0]?.id });

  useEffect(() => {
    let alive = true;
    setError(null);
    browseSharedFolder(item.shareId, folderId)
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(e?.message || 'Could not open the folder'));
    return () => {
      alive = false;
    };
  }, [item.shareId, folderId, reloadKey]);

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.modal} edges={['top', 'bottom']}>
        <View style={styles.toolbar}>
          <TouchableOpacity onPress={onClose} style={{ padding: 6 }} accessibilityLabel="Close">
            <X size={20} color={colors.slate[700]} />
          </TouchableOpacity>
          <View style={styles.info}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.crumbs}>
                {(data?.path ?? [{ id: '', name: item.name }]).map((p, i, all) => (
                  <View key={p.id || i} style={styles.crumbs}>
                    {i > 0 && <ChevronRight size={12} color={colors.slate[400]} />}
                    {i === all.length - 1 ? (
                      <Text style={styles.crumbOn}>{p.name}</Text>
                    ) : (
                      <TouchableOpacity onPress={() => setFolderId(p.id)}>
                        <Text style={styles.crumb}>{p.name}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ))}
              </View>
            </ScrollView>
            <Text style={styles.sub}>From {item.firmName} · {item.canDownload ? 'Full access' : 'View only'}</Text>
          </View>
        </View>
        <ScrollView contentContainerStyle={{ padding: spacing.md }}>
          {error ? (
            <Text style={styles.empty}>{error}</Text>
          ) : !data ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary[600]} />
          ) : data.folders.length === 0 && data.documents.length === 0 ? (
            <Text style={styles.empty}>This folder is empty.</Text>
          ) : (
            <>
              {data.folders.map((f) => (
                <TouchableOpacity key={f.id} onPress={() => setFolderId(f.id)} style={styles.listRow}>
                  <Folder size={18} color="#f59e0b" />
                  <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{f.name}</Text>
                  <Text style={styles.sub}>{f.documentCount}</Text>
                </TouchableOpacity>
              ))}
              {data.documents.map((d) => (
                <TouchableOpacity
                  key={d.id}
                  onPress={() => {
                    setFile({ documentId: d.id, name: d.name, viewAs: d.viewAs });
                    setReloadKey((k) => k + 1);
                  }}
                  style={styles.listRow}
                >
                  <FileText size={18} color={colors.slate[400]} />
                  <Text style={[styles.title, { flex: 1 }]} numberOfLines={1}>{d.name}</Text>
                  <Text style={styles.sub}>{d.category}</Text>
                </TouchableOpacity>
              ))}
            </>
          )}
        </ScrollView>
        {file && data && (
          <SharedVaultViewer
            shareId={item.shareId}
            file={file}
            firmName={item.firmName}
            canDownload={data.canDownload}
            trackPresence={false}
            onClose={() => setFile(null)}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,23,42,0.5)', justifyContent: 'center', padding: spacing.lg },
  sheet: { backgroundColor: '#fff', borderRadius: 16, padding: spacing.lg },
  sheetTitle: { fontSize: 18, fontWeight: '600', color: colors.slate[900] },
  sheetBody: { marginTop: spacing.sm, fontSize: 14, color: colors.slate[700] },
  agreeRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, padding: spacing.sm, borderWidth: 1, borderColor: colors.slate[200], borderRadius: 8 },
  box: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, borderColor: colors.slate[400], alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.primary[600], borderColor: colors.primary[600] },
  tick: { color: '#fff', fontSize: 13, fontWeight: '700' },
  agreeText: { flex: 1, fontSize: 14, color: colors.slate[700] },
  error: { marginTop: spacing.sm, color: colors.error[600], fontSize: 13 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.lg },
  cancelBtn: { paddingVertical: 10, paddingHorizontal: spacing.md },
  cancelText: { color: colors.slate[600], fontSize: 14 },
  agreeBtn: { backgroundColor: colors.primary[600], borderRadius: 8, paddingVertical: 10, paddingHorizontal: spacing.md, minWidth: 130, alignItems: 'center' },
  agreeBtnOff: { opacity: 0.5 },
  agreeBtnText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  section: { marginBottom: spacing.md },
  heading: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, color: colors.slate[500], marginBottom: spacing.xs, letterSpacing: 0.5 },
  card: { marginBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm },
  info: { flex: 1 },
  title: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.slate[900] },
  sub: { fontSize: typography.fontSize.xs, color: colors.slate[500] },
  modal: { flex: 1, backgroundColor: '#fff' },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.slate[200] },
  crumbs: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  crumb: { fontSize: typography.fontSize.sm, color: colors.slate[500] },
  crumbOn: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.slate[900] },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.slate[100] },
  empty: { textAlign: 'center', color: colors.slate[500], marginTop: 40 },
});
