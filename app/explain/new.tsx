import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import ExplainChat from '../../src/components/explain/ExplainChat';

export default function NewExplainScreen() {
  const { share } = useLocalSearchParams<{ share?: string }>();
  return <ExplainChat key={share ?? 'new'} shareId={share} />;
}
