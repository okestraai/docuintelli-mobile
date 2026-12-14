import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import ExplainChat from '../../src/components/explain/ExplainChat';

export default function NewExplainScreen() {
  const { share, fresh } = useLocalSearchParams<{ share?: string; fresh?: string }>();
  return <ExplainChat key={share ?? fresh ?? 'new'} shareId={share} />;
}
