import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useFocusEffect, useLocalSearchParams, router } from 'expo-router';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Platform,
  Modal as RNModal,
} from 'react-native';
import { useToast } from '../../src/contexts/ToastContext';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import {
  FileText,
  Search,
  Filter,
  Calendar,
  Eye,
  Plus,
  Trash2,
  FolderOpen,
  Shield,
  Sparkles,
  CheckCircle,
  Clock,
  AlertTriangle,
  MessageCircle,
  Tag,
  HeartPulse,
  ClipboardCheck,
  Cloud,
  FileSignature,
} from 'lucide-react-native';
import { useAuth } from '../../src/hooks/useAuth';
import { useDocuments } from '../../src/hooks/useDocuments';
import Card from '../../src/components/ui/Card';
import Button from '../../src/components/ui/Button';
import ConfirmModal from '../../src/components/subscription/ConfirmModal';
import GradientIcon from '../../src/components/ui/GradientIcon';
import LoadingSpinner from '../../src/components/ui/LoadingSpinner';
import * as WebBrowser from 'expo-web-browser';
import { WebView } from 'react-native-webview';
import { CloudProviderIcon } from '../../src/components/CloudProviderIcon';
import { CloudFileBrowserModal } from '../../src/components/CloudFileBrowserModal';
import { GoogleDrivePickerModal } from '../../src/components/GoogleDrivePickerModal';
import {
  getCloudProviders,
  getConnectUrl,
  disconnectProvider,
  finishConnection,
  CloudProvider,
} from '../../src/lib/cloudStorageApi';
import { colors } from '../../src/theme/colors';
import { typography } from '../../src/theme/typography';
import { spacing, borderRadius } from '../../src/theme/spacing';
import { DOCUMENT_CATEGORIES, type DocumentCategory, type Document } from '../../src/types/document';
import { AuditContent } from '../audit';
import SignatureRequestList from '../../src/components/esign/SignatureRequestList';
import { getMySignatures } from '../../src/lib/esignatureApi';
import { useSubscription } from '../../src/hooks/useSubscription';
import ScrollView from '../../src/components/ui/KeyboardScrollView';
import { SharedVaultSection } from '../../src/components/firm/SharedVaultSection';
import { listSharedVaultItems, type SharedVaultItem } from '../../src/lib/businessSharedApi';
import { BUSINESS_FEATURES_ENABLED } from '../../src/lib/config';
import { getObligationCounts } from '../../src/lib/obligationsApi';

type VaultTab = 'documents' | 'signatures' | 'health';

// ── Category icon mapping ────────────────────────────────────────────
const CATEGORY_ICONS: Record<DocumentCategory, React.ComponentType<any>> = {
  insurance: Shield,
  warranty: CheckCircle,
  lease: FileText,
  employment: FileText,
  contract: FileText,
  other: FileText,
};

// ── Status configuration ─────────────────────────────────────────────
const STATUS_CONFIG: Record<
  string,
  { color: string; bgColor: string; label: string; icon: React.ComponentType<any> }
> = {
  active: {
    color: colors.success[600],
    bgColor: colors.success[50],
    label: 'Active',
    icon: CheckCircle,
  },
  expiring: {
    color: colors.warning[600],
    bgColor: colors.warning[50],
    label: 'Expiring',
    icon: Clock,
  },
  expired: {
    color: colors.error[600],
    bgColor: colors.error[50],
    label: 'Expired',
    icon: AlertTriangle,
  },
};

// ── Helpers ──────────────────────────────────────────────────────────
function formatDate(dateString?: string): string {
  if (!dateString) return '';
  const d = new Date(dateString);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function getCategoryColor(category: DocumentCategory) {
  return colors.category[category] || colors.category.other;
}

// ── Main Screen ──────────────────────────────────────────────────────
const MODAL_CLOSE_MS = 500;

export default function VaultScreen() {
  const { isAuthenticated, user } = useAuth();
  const { documents, loading, isFromCache, deleteDocument, refetch } = useDocuments(isAuthenticated);
  const { showToast } = useToast();
  const { featureFlags } = useSubscription();
  // Cloud import (Google Drive / Dropbox / …) is a Pro/Family feature.
  const cloudEnabled = featureFlags.cloud_import;
  // E-signatures entry (Signatures tab) is hidden for Free.
  const esignEnabled = featureFlags.esignatures;
  const { tab } = useLocalSearchParams<{ tab?: string }>();

  // Tab state
  const [activeTab, setActiveTab] = useState<VaultTab>(tab === 'health' ? 'health' : 'documents');
  const hasSetInitialTab = useRef(false);
  const [pendingSignatureCount, setPendingSignatureCount] = useState(0);
  /** documentId → action-item counts, for the chips on the document cards. */
  const [obligationCounts, setObligationCounts] = useState<Record<string, { suggested: number; active: number; overdue: number }>>({});

  // Re-fetch documents whenever the screen gains focus
  useFocusEffect(useCallback(() => { refetch(); }, [refetch]));

  // Folders and files a firm shared with this person (business DECISIONS D9) — shown at the top of
  // the vault, as on the website, so nobody has to find "From your firms" in Settings to see them.
  // Re-read on focus: a firm can share, change or revoke at any time. Any failure shows nothing.
  const [sharedItems, setSharedItems] = useState<SharedVaultItem[]>([]);
  useFocusEffect(
    useCallback(() => {
      if (!BUSINESS_FEATURES_ENABLED || !isAuthenticated) return;
      let alive = true;
      listSharedVaultItems()
        .then((p) => alive && setSharedItems(p.items))
        .catch(() => alive && setSharedItems([]));
      return () => {
        alive = false;
      };
    }, [isAuthenticated]),
  );

  // Fetch pending signature count on mount (independent of Signatures tab)
  useFocusEffect(
    useCallback(() => {
      if (!user?.email) return;
      getMySignatures()
        .then((res) => {
          const received = res.data.received || [];
          const sent = res.data.sent || [];
          console.log('[Signatures] received:', received.length, 'sent:', sent.length);
          console.log('[Signatures] received statuses:', received.map((r: any) => `${r.signer_status}/${r.request_status}`));
          console.log('[Signatures] sent statuses:', sent.map((r: any) => r.status));
          // Match web logic exactly
          const pendingReceived = received.filter(
            (r: any) => r.signer_status !== 'signed' && r.request_status === 'pending'
          ).length;
          const pendingSent = sent.filter(
            (r: any) => r.status === 'pending'
          ).length;
          console.log('[Signatures] pendingReceived:', pendingReceived, 'pendingSent:', pendingSent);
          setPendingSignatureCount(pendingReceived + pendingSent);
        })
        .catch((err) => { console.log('[Signatures] error:', err); });
    }, [user?.email])
  );

  // Per-document action-item counts for the card chips. One request for the whole list —
  // fetching per card would be one request per card. Action items live on each document's
  // own screen, so these chips are how a user discovers there is anything to review.
  useFocusEffect(
    useCallback(() => {
      getObligationCounts()
        .then((counts) => setObligationCounts(counts.byDocument))
        .catch(() => { /* non-critical — chips just won't show */ });
    }, [])
  );

  // Sync tab when deep-linking to the health tab
  useFocusEffect(
    useCallback(() => {
      if (hasSetInitialTab.current) return;
      if (tab === 'health') {
        setActiveTab('health');
        hasSetInitialTab.current = true;
      }
    }, [tab])
  );

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<DocumentCategory | 'all'>('all');
  const [deleteTarget, setDeleteTarget] = useState<Document | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Cloud storage state
  const [cloudProviders, setCloudProviders] = useState<CloudProvider[]>([]);
  const [showCloudPicker, setShowCloudPicker] = useState(false);
  const [showCloudBrowser, setShowCloudBrowser] = useState(false);
  const [activeCloudProvider, setActiveCloudProvider] = useState<{ name: string; displayName: string } | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<CloudProvider | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [cloudConnecting, setCloudConnecting] = useState(false);
  const openingProvider = useRef(false);

  // Google Drive Picker
  const [showGoogleDrivePicker, setShowGoogleDrivePicker] = useState(false);

  // OAuth WebView state
  const [oauthUrl, setOauthUrl] = useState<string | null>(null);
  const [oauthProvider, setOauthProvider] = useState<{ name: string; displayName: string } | null>(null);

  // Load cloud providers on mount
  const loadCloudProviders = useCallback(async () => {
    try {
      const providers = await getCloudProviders();
      setCloudProviders(providers);
    } catch {
      // Non-critical
    }
  }, []);

  useEffect(() => { if (cloudEnabled) loadCloudProviders(); }, [cloudEnabled, loadCloudProviders]);

  // The web build comes back to this page, so a connection is finished from its address.
  useEffect(() => {
    if (Platform.OS !== 'web' || !cloudEnabled) return;
    const params = new URLSearchParams(window.location.search);
    const provider = params.get('cloud_connected');
    if (provider !== 'google_drive' && provider !== 'dropbox') return;
    window.history.replaceState({}, '', window.location.pathname);
    finishConnection(provider, `?${params.toString()}`)
      .then(() => getCloudProviders())
      .then(setCloudProviders)
      .catch((err: Error) => showToast(err.message || 'Failed to connect', 'error'));
  }, [cloudEnabled, showToast]);

  // iOS won't open a modal while another is still closing, and the screen then stops responding.
  const openProvider = useCallback(async (provider: { name: CloudProvider['name']; displayName: string }) => {
    openingProvider.current = true;
    await new Promise((resolve) => setTimeout(resolve, MODAL_CLOSE_MS));
    openingProvider.current = false;
    if (provider.name === 'google_drive') {
      setShowGoogleDrivePicker(true);
    } else {
      setActiveCloudProvider({ name: provider.name, displayName: provider.displayName });
      setShowCloudBrowser(true);
    }
  }, []);

  // Handle OAuth WebView navigation — detect when OAuth is complete
  const handleOAuthNavigation = useCallback((navState: { url: string }) => {
    const url = navState.url;
    // Backend redirects to docuintelli://vault?cloud_connected=... after OAuth
    if (url.startsWith('docuintelli://') || url.includes('cloud_connected=') || url.includes('docuintelli.com/vault')) {
      // OAuth completed — close WebView and check connection
      setOauthUrl(null);
      const provider = oauthProvider;
      setOauthProvider(null);
      if (provider) {
        (async () => {
          try {
            await finishConnection(provider.name, url);
            const providers = await getCloudProviders();
            setCloudProviders(providers);
            const updated = providers.find(p => p.name === provider.name);
            if (updated?.connected) {
              showToast(`${provider.displayName} connected!`, 'success');
              await openProvider(provider);
            } else {
              showToast(`${provider.displayName} not connected. Please try again.`, 'warning');
            }
          } catch (err: any) {
            showToast(err.message || 'Failed to check connection', 'error');
          }
        })();
      }
      return false; // prevent loading the redirect URL
    }
    return true;
  }, [oauthProvider, openProvider, showToast]);

  const handlePickProvider = useCallback(async (provider: CloudProvider) => {
    setShowCloudPicker(false);
    if (provider.connected) {
      await openProvider(provider);
      return;
    } else {
      // Open OAuth flow
      setCloudConnecting(true);
      try {
        const url = await getConnectUrl(provider.name);
        if (!url) return;

        if (Platform.OS === 'ios') {
          // iOS: use system browser — Google blocks OAuth in embedded WebViews
          // Redirect to custom scheme so browser closes and returns to app
          const result = await WebBrowser.openAuthSessionAsync(
            url,
            `docuintelli://vault?cloud_connected=${provider.name}`
          );
          if (result.type === 'success' && result.url?.includes('cloud_connected=')) {
            await finishConnection(provider.name, result.url);
            const providers = await getCloudProviders();
            setCloudProviders(providers);
            const updated = providers.find(p => p.name === provider.name);
            if (updated?.connected) {
              showToast(`${provider.displayName} connected!`, 'success');
              setCloudConnecting(false);
              await openProvider(provider);
            } else {
              showToast(`${provider.displayName} not connected. Please try again.`, 'warning');
            }
          }
        } else {
          // Android: use in-app WebView (works fine)
          setOauthProvider({ name: provider.name, displayName: provider.displayName });
          setOauthUrl(url);
        }
      } catch (err: any) {
        showToast(err.message || 'Failed to connect', 'error');
      } finally {
        setCloudConnecting(false);
      }
    }
  }, [openProvider, showToast]);

  const handleDisconnect = useCallback(async () => {
    if (!disconnectTarget) return;
    setDisconnecting(true);
    try {
      await disconnectProvider(disconnectTarget.name);
      showToast(`${disconnectTarget.displayName} disconnected`, 'success');
      setDisconnectTarget(null);
      await loadCloudProviders();
    } catch {
      showToast('Failed to disconnect', 'error');
    } finally {
      setDisconnecting(false);
    }
  }, [disconnectTarget, loadCloudProviders, showToast]);

  const filtered = useMemo(() => {
    let list = documents;
    if (selectedCategory !== 'all') list = list.filter((d) => d.category === selectedCategory);
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (d) =>
          d.name.toLowerCase().includes(q) ||
          (d.tags && d.tags.some((t) => t.toLowerCase().includes(q)))
      );
    }
    return list;
  }, [documents, selectedCategory, search]);

  const handleDelete = useCallback((doc: Document) => {
    setDeleteTarget(doc);
  }, []);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDocument(deleteTarget.id);
      showToast('Document deleted', 'success');
      setDeleteTarget(null);
    } catch {
      showToast('Failed to delete document. Please try again.', 'error');
    } finally {
      setDeleting(false);
    }
  }, [deleteTarget, deleteDocument, showToast]);

  const handleNavigateToDocument = useCallback((id: string) => {
    router.push({ pathname: '/document/[id]', params: { id } });
  }, []);

  // ── Title + Tabs Section ─────────────────────────────────────────
  const renderTitleAndTabs = () => (
    <>
      {/* Title row */}
      <View style={styles.titleRow}>
        <View style={styles.titleLeft}>
          <GradientIcon size={42}>
            <FileText size={22} color={colors.white} />
          </GradientIcon>
          <View style={styles.titleTextGroup}>
            <Text style={styles.title}>Document Vault</Text>
            <Text style={styles.subtitle}>
              {documents.length} document{documents.length !== 1 ? 's' : ''} stored securely
            </Text>
          </View>
        </View>
        <View style={styles.headerButtons}>
          {cloudEnabled && (
            <TouchableOpacity
              style={styles.cloudButton}
              onPress={() => { if (!openingProvider.current) setShowCloudPicker(true); }}
              activeOpacity={0.8}
            >
              <Cloud size={18} color={colors.primary[600]} strokeWidth={2} />
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.addButton}
            onPress={() => router.push('/upload')}
            activeOpacity={0.8}
          >
            <LinearGradient
              colors={[...colors.gradient.primary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.addButtonGradient}
            >
              <Plus size={20} color={colors.white} strokeWidth={2.5} />
            </LinearGradient>
          </TouchableOpacity>
        </View>
      </View>

      {/* Connected cloud sources */}
      {cloudEnabled && cloudProviders.filter(p => p.connected).length > 0 && (
        <View style={styles.connectedRow}>
          {cloudProviders.filter(p => p.connected).map(p => (
            <View key={p.name} style={styles.connectedPill}>
              <TouchableOpacity
                style={styles.connectedPillContent}
                onPress={() => {
                  if (p.name === 'google_drive') {
                    setShowGoogleDrivePicker(true);
                  } else {
                    setActiveCloudProvider({ name: p.name, displayName: p.displayName });
                    setShowCloudBrowser(true);
                  }
                }}
                activeOpacity={0.7}
              >
                <CloudProviderIcon provider={p.name} size={14} />
                <Text style={styles.connectedText} numberOfLines={1}>
                  {p.email || p.displayName}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => setDisconnectTarget(p)} hitSlop={8}>
                <Text style={styles.connectedClose}>{'\u00D7'}</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {/* Vault tab — segmented control */}
      <View style={styles.tabRow}>
        <View style={styles.tabSegmentedControl}>
          <TouchableOpacity
            onPress={() => setActiveTab('documents')}
            activeOpacity={0.7}
            style={[styles.tabSegment, activeTab === 'documents' && styles.tabSegmentActive]}
          >
            <FolderOpen size={14} color={activeTab === 'documents' ? colors.primary[700] : colors.slate[400]} strokeWidth={2} />
            <Text style={[styles.tabSegmentText, activeTab === 'documents' && styles.tabSegmentTextActive]} numberOfLines={1}>
              Docs
            </Text>
            <View style={[styles.tabBadge, activeTab === 'documents' && styles.tabBadgeActive]}>
              <Text style={[styles.tabBadgeText, activeTab === 'documents' && styles.tabBadgeTextActive]}>
                {documents.length}
              </Text>
            </View>
          </TouchableOpacity>
          {esignEnabled && (
            <TouchableOpacity
              onPress={() => setActiveTab('signatures')}
              activeOpacity={0.7}
              style={[styles.tabSegment, activeTab === 'signatures' && styles.tabSegmentActive]}
            >
              <FileSignature size={14} color={activeTab === 'signatures' ? colors.primary[700] : colors.slate[400]} strokeWidth={2} />
              <Text style={[styles.tabSegmentText, activeTab === 'signatures' && styles.tabSegmentTextActive]} numberOfLines={1}>
                Signatures
              </Text>
              {pendingSignatureCount > 0 && (
                <View style={styles.pendingBadge}>
                  <Text style={styles.pendingBadgeText}>
                    {pendingSignatureCount}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          )}
          <TouchableOpacity
            onPress={() => setActiveTab('health')}
            activeOpacity={0.7}
            style={[styles.tabSegment, activeTab === 'health' && styles.tabSegmentActive]}
          >
            <HeartPulse size={14} color={activeTab === 'health' ? colors.primary[700] : colors.slate[400]} strokeWidth={2} />
            <Text style={[styles.tabSegmentText, activeTab === 'health' && styles.tabSegmentTextActive]} numberOfLines={1}>
              Health
            </Text>
          </TouchableOpacity>
        </View>
      </View>

    </>
  );

  // ── Document Filters ────────────────────────────────────────────
  const renderDocumentFilters = () => (
    <>
      {/* Search bar */}
      <View style={styles.searchContainer}>
        <View style={styles.searchIconContainer}>
          <Search size={18} color={colors.slate[400]} />
        </View>
        <TextInput
          style={styles.searchInput}
          placeholder="Search by name or tag..."
          placeholderTextColor={colors.slate[400]}
          value={search}
          onChangeText={setSearch}
          returnKeyType="search"
          autoCorrect={false}
        />
        {search.length > 0 && (
          <TouchableOpacity
            style={styles.searchClear}
            onPress={() => setSearch('')}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text style={styles.searchClearText}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Category filter chips */}
      <FlatList
        horizontal
        showsHorizontalScrollIndicator={false}
        data={[{ value: 'all' as const, label: 'All' }, ...DOCUMENT_CATEGORIES]}
        keyExtractor={(item) => item.value}
        contentContainerStyle={styles.filterRow}
        renderItem={({ item }) => {
          const isActive = selectedCategory === item.value;
          const catColor =
            item.value !== 'all' ? getCategoryColor(item.value as DocumentCategory) : null;

          return (
            <TouchableOpacity
              style={[
                styles.filterChip,
                isActive && styles.filterChipActive,
                !isActive && catColor && { borderColor: catColor.border },
              ]}
              onPress={() => setSelectedCategory(item.value as any)}
              activeOpacity={0.7}
            >
              {isActive ? (
                <LinearGradient
                  colors={[...colors.gradient.primary]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={styles.filterChipGradient}
                >
                  <Text style={styles.filterTextActive}>{item.label}</Text>
                  {item.value === 'all' && (
                    <View style={styles.chipCount}>
                      <Text style={styles.chipCountText}>{documents.length}</Text>
                    </View>
                  )}
                </LinearGradient>
              ) : (
                <View style={styles.filterChipInner}>
                  <Text style={[styles.filterText, catColor && { color: catColor.text }]}>
                    {item.label}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
          );
        }}
      />


      {/* Results count when filtered */}
      {(search.trim() || selectedCategory !== 'all') && (
        <View style={styles.resultsBar}>
          <Filter size={14} color={colors.slate[400]} />
          <Text style={styles.resultsText}>
            {filtered.length} result{filtered.length !== 1 ? 's' : ''}
            {selectedCategory !== 'all' ? ` in ${selectedCategory}` : ''}
            {search.trim() ? ` for "${search}"` : ''}
          </Text>
        </View>
      )}
    </>
  );

  // ── Combined Header ───────────────────────────────────────────────
  const renderHeader = () => (
    <View style={styles.headerSection}>
      {renderTitleAndTabs()}
      {isFromCache && activeTab === 'documents' && (
        <View style={styles.cacheBanner}>
          <Text style={styles.cacheBannerText}>Showing cached data — you&apos;re offline</Text>
        </View>
      )}
      {activeTab === 'documents' && renderDocumentFilters()}
    </View>
  );

  // ── Document Card ──────────────────────────────────────────────────
  const renderDocumentCard = ({ item }: { item: Document }) => {
    const catColor = getCategoryColor(item.category);
    const statusConf = STATUS_CONFIG[item.status] || STATUS_CONFIG.active;
    const CategoryIcon = CATEGORY_ICONS[item.category] || FileText;
    const StatusIcon = statusConf.icon;

    return (
      <View style={styles.cardTouchable}>
        <Card style={styles.docCard}>
          {/* Tappable content area — navigates to document */}
          <TouchableOpacity
            onPress={() => handleNavigateToDocument(item.id)}
            activeOpacity={0.7}
          >
            {/* Top row: icon + info + status */}
            <View style={styles.cardTopRow}>
              {/* Category icon */}
              <View style={[styles.categoryIconBox, { backgroundColor: catColor.bg }]}>
                <CategoryIcon size={18} color={catColor.text} />
              </View>

              {/* Document info */}
              <View style={styles.cardInfo}>
                <Text style={styles.docName} numberOfLines={1}>
                  {item.name}
                </Text>
                <View style={styles.metaRow}>
                  <View style={[styles.categoryBadge, { backgroundColor: catColor.bg, borderColor: catColor.border }]}>
                    <Text style={[styles.categoryBadgeText, { color: catColor.text }]}>
                      {item.category.charAt(0).toUpperCase() + item.category.slice(1)}
                    </Text>
                  </View>
                  <View style={styles.metaSeparator} />
                  <Calendar size={11} color={colors.slate[400]} />
                  <Text style={styles.metaText}>{formatDate(item.upload_date || item.created_at)}</Text>
                  {item.size && item.size !== '0 KB' && (
                    <>
                      <View style={styles.metaSeparator} />
                      <Text style={styles.metaText}>{item.size}</Text>
                    </>
                  )}
                </View>
              </View>

              {/* Status indicator */}
              <View style={[styles.statusPill, { backgroundColor: statusConf.bgColor }]}>
                <StatusIcon size={12} color={statusConf.color} />
                <Text style={[styles.statusText, { color: statusConf.color }]}>
                  {statusConf.label}
                </Text>
              </View>
            </View>

            {/* Tags row */}
            {item.tags && item.tags.length > 0 && (
              <View style={styles.tagsContainer}>
                <Tag size={11} color={colors.slate[400]} style={styles.tagIcon} />
                <View style={styles.tagRow}>
                  {item.tags.slice(0, 3).map((tag) => (
                    <View key={tag} style={styles.tagChip}>
                      <Text style={styles.tagText}>{tag}</Text>
                    </View>
                  ))}
                  {item.tags.length > 3 && (
                    <Text style={styles.moreTag}>+{item.tags.length - 3}</Text>
                  )}
                </View>
              </View>
            )}

            {/* Expiration date if applicable */}
            {item.expiration_date && (
              <View style={styles.expirationRow}>
                <Clock size={12} color={colors.slate[400]} />
                <Text style={styles.expirationText}>
                  Expires {formatDate(item.expiration_date)}
                </Text>
              </View>
            )}

            {/* Action items live on the document's own screen, so this chip is how a user
                discovers there is anything to review without opening every document. */}
            {(() => {
              const counts = obligationCounts[item.id];
              if (!counts || (!counts.suggested && !counts.overdue)) return null;
              const overdue = counts.overdue > 0;
              return (
                <View style={[styles.actionItemChip, overdue ? styles.actionItemChipOverdue : styles.actionItemChipPending]}>
                  <ClipboardCheck size={12} color={overdue ? colors.error[700] : colors.warning[700]} />
                  <Text style={[styles.actionItemChipText, { color: overdue ? colors.error[700] : colors.warning[700] }]}>
                    {overdue
                      ? `${counts.overdue} reminder${counts.overdue === 1 ? '' : 's'} overdue`
                      : `${counts.suggested} action item${counts.suggested === 1 ? '' : 's'}`}
                  </Text>
                </View>
              );
            })()}
          </TouchableOpacity>

          {/* Divider */}
          <View style={styles.cardDivider} />

          {/* Action buttons — outside the navigating touchable to prevent event conflicts */}
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.actionButton}
              onPress={() => handleNavigateToDocument(item.id)}
              activeOpacity={0.7}
            >
              <Eye size={15} color={colors.primary[600]} />
              <Text style={styles.actionButtonText}>View</Text>
            </TouchableOpacity>

            <View style={styles.actionSeparator} />

            <TouchableOpacity
              style={styles.actionButton}
              onPress={() =>
                router.push({ pathname: '/document/[id]', params: { id: item.id, tab: 'chat' } })
              }
              activeOpacity={0.7}
            >
              <MessageCircle size={15} color={colors.teal[600]} />
              <Text style={[styles.actionButtonText, { color: colors.teal[600] }]}>Chat</Text>
            </TouchableOpacity>

            <View style={styles.actionSeparator} />

            <TouchableOpacity
              style={styles.actionButton}
              onPress={() => handleDelete(item)}
              activeOpacity={0.7}
            >
              <Trash2 size={15} color={colors.error[500]} />
              <Text style={[styles.actionButtonText, { color: colors.error[500] }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        </Card>
      </View>
    );
  };

  // ── Empty State ────────────────────────────────────────────────────
  const renderEmptyState = () => {
    const isFiltering = search.trim() || selectedCategory !== 'all';

    return (
      <View style={styles.emptyContainer}>
        {/* Large gradient circle with icon */}
        <View style={styles.emptyIconOuter}>
          <LinearGradient
            colors={[...colors.gradient.primaryLight]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.emptyIconCircle}
          >
            <LinearGradient
              colors={[...colors.gradient.primary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.emptyIconInner}
            >
              {isFiltering ? (
                <Search size={28} color={colors.white} />
              ) : (
                <FolderOpen size={28} color={colors.white} />
              )}
            </LinearGradient>
          </LinearGradient>
        </View>

        <Text style={styles.emptyTitle}>
          {isFiltering ? 'No matches found' : 'No documents yet'}
        </Text>
        <Text style={styles.emptySubtitle}>
          {isFiltering
            ? 'Try adjusting your search or filters to find what you need.'
            : 'Your secure document vault is ready. Upload your first document to get started.'}
        </Text>

        {!isFiltering && (
          <>
            <Button
              title="Upload Your First Document"
              onPress={() => router.push('/upload')}
              variant="primary"
              size="lg"
              icon={<Plus size={18} color={colors.white} />}
              style={styles.emptyButton}
            />

            {/* Trust badges */}
            <View style={styles.trustBadgesRow}>
              <View style={styles.trustBadge}>
                <Shield size={14} color={colors.primary[600]} />
                <Text style={styles.trustBadgeText}>256-bit encrypted</Text>
              </View>
              <View style={styles.trustBadgeSeparator} />
              <View style={styles.trustBadge}>
                <Sparkles size={14} color={colors.teal[600]} />
                <Text style={styles.trustBadgeText}>AI-powered</Text>
              </View>
            </View>
          </>
        )}

        {isFiltering && (
          <TouchableOpacity
            style={styles.clearFiltersButton}
            onPress={() => {
              setSearch('');
              setSelectedCategory('all');
            }}
            activeOpacity={0.7}
          >
            <Text style={styles.clearFiltersText}>Clear all filters</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  // ── Render ─────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Background gradient at top */}
      <LinearGradient
        colors={[colors.primary[50], colors.slate[50]]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={styles.bgGradient}
      />

      {activeTab === 'signatures' ? (
        <View style={{ flex: 1 }}>
          <View style={styles.headerSection}>
            {renderTitleAndTabs()}
          </View>
          <SignatureRequestList
            userEmail={user?.email || ''}
            onRefreshDocuments={refetch}
            onPendingCountChange={setPendingSignatureCount}
          />
        </View>
      ) : activeTab === 'health' ? (
        <ScrollView
          contentContainerStyle={styles.healthScrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.headerSection}>
            {renderTitleAndTabs()}
          </View>
          <View style={{ paddingHorizontal: spacing.lg, gap: spacing.lg }}>
            <AuditContent embedded />
          </View>
        </ScrollView>
      ) : loading && documents.length === 0 ? (
        <>
          {renderHeader()}
          <LoadingSpinner fullScreen />
        </>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.id}
          renderItem={renderDocumentCard}
          // Elements, not the functions. Passed as a function, the header is treated as a
          // component TYPE — and renderHeader is a new function on every render, so React saw a
          // new type each time and remounted the whole header. The search box lives in it: every
          // keystroke set state, re-rendered, remounted the TextInput and dropped the keyboard,
          // so a word could never be finished. An element is reconciled by its tree instead, and
          // the input keeps its identity across renders.
          ListHeaderComponent={
            <>
              {renderHeader()}
              {sharedItems.length > 0 && (
                <View style={{ paddingHorizontal: spacing.lg }}>
                  <SharedVaultSection items={sharedItems} />
                </View>
              )}
            </>
          }
          ListEmptyComponent={sharedItems.length > 0 ? null : renderEmptyState()}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={refetch}
              tintColor={colors.primary[600]}
              colors={[colors.primary[600]]}
            />
          }
        />
      )}
      <ConfirmModal
        visible={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete Document"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? This action cannot be undone.`}
        confirmLabel="Delete"
        confirmVariant="danger"
        loading={deleting}
      />

      {/* Cloud provider picker bottom sheet */}
      {showCloudPicker && (
        <RNModal visible transparent animationType="fade" onRequestClose={() => setShowCloudPicker(false)}>
          <TouchableOpacity style={styles.pickerOverlay} activeOpacity={1} onPress={() => setShowCloudPicker(false)}>
            <View style={styles.pickerSheet}>
              <Text style={styles.pickerTitle}>Import from Cloud</Text>
              {cloudProviders.map(p => (
                <TouchableOpacity
                  key={p.name}
                  style={styles.pickerProviderRow}
                  onPress={() => handlePickProvider(p)}
                  activeOpacity={0.7}
                >
                  <CloudProviderIcon provider={p.name} size={20} />
                  <Text style={styles.pickerProviderName}>{p.displayName}</Text>
                  {p.connected ? (
                    <Text style={styles.pickerConnectedBadge}>Connected</Text>
                  ) : (
                    <Text style={styles.pickerConnectBadge}>Connect</Text>
                  )}
                </TouchableOpacity>
              ))}
            </View>
          </TouchableOpacity>
        </RNModal>
      )}

      {/* Cloud connecting overlay */}
      {cloudConnecting && (
        <RNModal visible transparent animationType="fade">
          <View style={styles.pickerOverlay}>
            <View style={[styles.pickerSheet, { alignItems: 'center', paddingVertical: spacing['3xl'] }]}>
              <LoadingSpinner />
              <Text style={[styles.pickerTitle, { marginTop: spacing.md }]}>Connecting...</Text>
              <Text style={{ fontSize: typography.fontSize.sm, color: colors.slate[500] }}>Opening authentication...</Text>
            </View>
          </View>
        </RNModal>
      )}

      {/* Disconnect confirmation */}
      <ConfirmModal
        visible={!!disconnectTarget}
        onClose={() => setDisconnectTarget(null)}
        onConfirm={handleDisconnect}
        title={`Disconnect ${disconnectTarget?.displayName || ''}`}
        message={`Are you sure you want to disconnect ${disconnectTarget?.displayName || ''}? Previously imported documents will remain in your vault.`}
        confirmLabel="Disconnect"
        confirmVariant="danger"
        loading={disconnecting}
      />

      {/* Google Drive — Picker API (required for drive.file scope) */}
      <GoogleDrivePickerModal
        visible={showGoogleDrivePicker}
        onClose={() => setShowGoogleDrivePicker(false)}
        onImportComplete={() => { refetch(); }}
      />

      {/* Cloud file browser — used for non-Google Drive providers */}
      {activeCloudProvider && (
        <CloudFileBrowserModal
          visible={showCloudBrowser}
          onClose={() => { setShowCloudBrowser(false); setActiveCloudProvider(null); }}
          provider={activeCloudProvider.name}
          providerDisplayName={activeCloudProvider.displayName}
          onImportComplete={() => { refetch(); }}
        />
      )}

      {/* OAuth WebView modal — handles Google/cloud provider sign-in in-app */}
      <RNModal
        visible={!!oauthUrl}
        animationType="slide"
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        onRequestClose={() => { setOauthUrl(null); setOauthProvider(null); }}
      >
        <View style={{ flex: 1, backgroundColor: colors.white }}>
          <View style={{
            flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
            paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
            borderBottomWidth: 1, borderBottomColor: colors.slate[200],
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <Cloud size={20} color={colors.primary[600]} />
              <Text style={{ fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold as any, color: colors.slate[900] }}>
                Connect {oauthProvider?.displayName || 'Cloud Storage'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => { setOauthUrl(null); setOauthProvider(null); }}
              style={{ padding: spacing.xs }}
            >
              <Text style={{ fontSize: typography.fontSize.sm, color: colors.slate[500] }}>Cancel</Text>
            </TouchableOpacity>
          </View>
          {oauthUrl && (
            <WebView
              source={{ uri: oauthUrl }}
              style={{ flex: 1 }}
              javaScriptEnabled
              domStorageEnabled
              thirdPartyCookiesEnabled
              sharedCookiesEnabled
              onShouldStartLoadWithRequest={(request) => handleOAuthNavigation({ url: request.url })}
              onNavigationStateChange={(navState) => handleOAuthNavigation(navState)}
              userAgent="Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
            />
          )}
        </View>
      </RNModal>

    </SafeAreaView>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.slate[50],
  },
  bgGradient: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 200,
  },
  listContent: {
    paddingBottom: spacing.xl,
  },
  healthScrollContent: {
    paddingBottom: spacing.xl,
  },

  // ── Tab Segmented Control ────────────────────────────────────────────
  tabRow: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
  },
  tabSegmentedControl: {
    flexDirection: 'row',
    backgroundColor: colors.slate[100],
    borderRadius: borderRadius.xl,
    padding: 3,
    gap: 3,
  },
  tabSegment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 10,
    paddingHorizontal: 6,
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
  },
  tabSegmentActive: {
    backgroundColor: colors.white,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  tabSegmentText: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold as any,
    color: colors.slate[500],
  },
  tabSegmentTextActive: {
    color: colors.primary[700],
  },
  tabBadge: {
    backgroundColor: colors.slate[200],
    borderRadius: borderRadius.full,
    paddingHorizontal: 5,
    paddingVertical: 1,
    minWidth: 18,
    alignItems: 'center' as const,
  },
  tabBadgeActive: {
    backgroundColor: colors.primary[100],
  },
  tabBadgeText: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.bold as any,
    color: colors.slate[500],
  },
  tabBadgeTextActive: {
    color: colors.primary[700],
  },
  pendingBadge: {
    backgroundColor: colors.error[500],
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 1,
    minWidth: 20,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  // Chip on the document card pointing at that document's action items. Amber for items
  // waiting to be reviewed (an invitation), red once a reminder is actually overdue.
  actionItemChip: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    alignSelf: 'flex-start' as const,
    gap: 5,
    marginTop: spacing.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
  },
  actionItemChipPending: {
    backgroundColor: colors.warning[50],
    borderColor: colors.warning[200],
  },
  actionItemChipOverdue: {
    backgroundColor: colors.error[50],
    borderColor: colors.error[200],
  },
  actionItemChipText: {
    fontSize: 11,
    fontWeight: typography.fontWeight.medium as any,
  },
  pendingBadgeText: {
    fontSize: 10,
    fontWeight: typography.fontWeight.bold as any,
    color: colors.white,
  },

  // ── Header ─────────────────────────────────────────────────────────
  headerSection: {
    paddingTop: spacing.md,
  },
  cacheBanner: {
    backgroundColor: colors.info[50],
    borderRadius: 8,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
  },
  cacheBannerText: {
    fontSize: typography.fontSize.xs,
    color: colors.info[700],
    textAlign: 'center',
    fontWeight: typography.fontWeight.medium,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.lg,
  },
  titleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  titleTextGroup: {
    flex: 1,
  },
  title: {
    fontSize: typography.fontSize['2xl'],
    fontWeight: typography.fontWeight.bold,
    color: colors.slate[900],
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: typography.fontSize.sm,
    color: colors.slate[500],
    marginTop: 2,
  },
  headerButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  cloudButton: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.xl,
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.primary[200],
    alignItems: 'center',
    justifyContent: 'center',
  },
  addButton: {
    shadowColor: colors.primary[600],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  addButtonGradient: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Connected cloud sources ────────────────────────────────────────
  connectedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  connectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.slate[200],
    paddingLeft: spacing.sm,
    paddingRight: spacing.xs,
    paddingVertical: spacing.xs,
    gap: spacing.xs,
  },
  connectedPillContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  connectedText: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[500],
    maxWidth: 140,
  },
  connectedClose: {
    fontSize: 16,
    color: colors.slate[400],
    paddingHorizontal: 4,
  },

  // ── Cloud picker sheet ─────────────────────────────────────────────
  pickerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  pickerSheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: borderRadius['2xl'],
    borderTopRightRadius: borderRadius['2xl'],
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xl,
    paddingBottom: spacing['3xl'],
  },
  pickerTitle: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.semibold as any,
    color: colors.slate[900],
    marginBottom: spacing.lg,
  },
  pickerProviderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.lg,
  },
  pickerProviderName: {
    flex: 1,
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.medium as any,
    color: colors.slate[700],
  },
  pickerConnectedBadge: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.medium as any,
    color: colors.primary[600],
  },
  pickerConnectBadge: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
  },

  // ── Search ─────────────────────────────────────────────────────────
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
    backgroundColor: colors.white,
    borderRadius: borderRadius.xl,
    borderWidth: 1,
    borderColor: colors.slate[200],
    paddingHorizontal: spacing.md,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 4,
    elevation: 1,
  },
  searchIconContainer: {
    marginRight: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: typography.fontSize.base,
    color: colors.slate[900],
    paddingVertical: Platform.OS === 'ios' ? 14 : 12,
  },
  searchClear: {
    paddingLeft: spacing.sm,
  },
  searchClearText: {
    fontSize: typography.fontSize.sm,
    color: colors.primary[600],
    fontWeight: typography.fontWeight.medium,
  },

  // ── Filters ────────────────────────────────────────────────────────
  filterRow: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  filterChip: {
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.slate[200],
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  filterChipActive: {
    borderWidth: 0,
    shadowColor: colors.primary[600],
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  filterChipGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
  },
  filterChipInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  filterText: {
    fontSize: typography.fontSize.sm,
    color: colors.slate[600],
    fontWeight: typography.fontWeight.medium,
  },
  filterTextActive: {
    color: colors.white,
    fontWeight: typography.fontWeight.semibold,
    fontSize: typography.fontSize.sm,
  },
  chipCount: {
    backgroundColor: 'rgba(255,255,255,0.25)',
    borderRadius: borderRadius.full,
    paddingHorizontal: 6,
    paddingVertical: 1,
    minWidth: 20,
    alignItems: 'center',
  },
  chipCountText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: typography.fontWeight.bold,
  },

  // ── Results bar ────────────────────────────────────────────────────
  resultsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.sm,
  },
  resultsText: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
  },

  // ── Document Card ──────────────────────────────────────────────────
  cardTouchable: {
    marginHorizontal: spacing.xl,
    marginBottom: spacing.md,
  },
  docCard: {
    marginBottom: 0,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  categoryIconBox: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardInfo: {
    flex: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  docName: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[900],
    letterSpacing: -0.1,
    marginBottom: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexWrap: 'wrap',
  },
  categoryBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
    borderWidth: 1,
  },
  categoryBadgeText: {
    fontSize: 11,
    fontWeight: typography.fontWeight.medium,
  },
  metaSeparator: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: colors.slate[300],
    marginHorizontal: 2,
  },
  metaText: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
  },

  // ── Status pill ────────────────────────────────────────────────────
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
  },
  statusText: {
    fontSize: 11,
    fontWeight: typography.fontWeight.semibold,
  },

  // ── Tags ───────────────────────────────────────────────────────────
  tagsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.sm,
    paddingLeft: 52, // Align with text content (40px icon + 12px gap)
  },
  tagIcon: {
    marginRight: 4,
  },
  tagRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
    flex: 1,
  },
  tagChip: {
    backgroundColor: colors.slate[100],
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  tagText: {
    fontSize: 11,
    color: colors.slate[600],
    fontWeight: typography.fontWeight.medium,
  },
  moreTag: {
    fontSize: 11,
    color: colors.slate[400],
    alignSelf: 'center',
    fontWeight: typography.fontWeight.medium,
  },

  // ── Expiration row ─────────────────────────────────────────────────
  expirationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.sm,
    paddingLeft: 52,
  },
  expirationText: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
  },

  // ── Card divider ───────────────────────────────────────────────────
  cardDivider: {
    height: 1,
    backgroundColor: colors.slate[100],
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    marginHorizontal: -spacing.lg, // Extend to card edges
  },

  // ── Action row ─────────────────────────────────────────────────────
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  actionButtonText: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.medium,
    color: colors.primary[600],
  },
  actionSeparator: {
    width: 1,
    height: 20,
    backgroundColor: colors.slate[100],
  },

  // ── Empty State ────────────────────────────────────────────────────
  emptyContainer: {
    alignItems: 'center',
    paddingTop: spacing['4xl'],
    paddingHorizontal: spacing['3xl'],
  },
  emptyIconOuter: {
    marginBottom: spacing['2xl'],
  },
  emptyIconCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIconInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary[600],
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  emptyTitle: {
    fontSize: typography.fontSize.xl,
    fontWeight: typography.fontWeight.bold,
    color: colors.slate[900],
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: typography.fontSize.base,
    color: colors.slate[500],
    textAlign: 'center',
    lineHeight: typography.fontSize.base * typography.lineHeight.relaxed,
    marginBottom: spacing['2xl'],
  },
  emptyButton: {
    marginBottom: spacing['2xl'],
  },
  trustBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  trustBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.white,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.slate[200],
  },
  trustBadgeText: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[600],
    fontWeight: typography.fontWeight.medium,
  },
  trustBadgeSeparator: {
    width: 1,
    height: 16,
    backgroundColor: colors.slate[200],
  },
  clearFiltersButton: {
    marginTop: spacing.lg,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.primary[200],
    backgroundColor: colors.primary[50],
  },
  clearFiltersText: {
    color: colors.primary[700],
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.medium,
  },
});
