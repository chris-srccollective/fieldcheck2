import React, { useMemo } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Card, Dim, Disclaimer, H, Label } from '../ui/components';
import { ScoreHelpLink } from '../ui/ScoreHelpLink';
import { C } from '../ui/theme';
import { fmtDate, fmtRange } from '../engine/rules';
import { checkForPackUpdate, usePackState } from '../lib/packStore';

const open = (url: string) => { if (Platform.OS === 'web') { try { window.open(url, '_blank', 'noopener'); } catch {} } else Linking.openURL(url); };

export default function RulesScreen() {
  const { pack: PACK, source, status, checking, lastCheck } = usePackState();
  const sw = PACK.statewide;

  const summary = useMemo(() => {
    const units = Object.values(PACK.counties).flatMap((c) => c.units);
    const noSeason = (PACK.noWhitetailSeason ?? []).length;
    return {
      counties: Object.keys(PACK.counties).length,
      noSeason,
      ar: Object.values(PACK.counties).filter((c) => c.units.some((u) => u.antlerRestricted)).length,
      split: Object.values(PACK.counties).filter((c) => c.units.length > 1).map((c) => c.name),
      antlerlessUnclear: units.filter((u) => u.antlerless.mode === 'unknown').length,
      units: units.length,
    };
  }, [PACK]);

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Card style={PACK.reviewStatus === 'draft' ? { borderColor: C.warn } : undefined}>
        <H>Rules on this phone</H>
        <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{PACK.stateName} · {PACK.species} · {PACK.seasonYear}</Text>
        <Dim>
          Updated from TPWD {fmtDate(PACK.builtAt)} · {source === 'downloaded' ? 'downloaded update' : 'built into the app'}
          {PACK.reviewStatus === 'reviewed' && PACK.reviewedBy ? ` · reviewed by ${PACK.reviewedBy}` : ''}
        </Dim>
        {PACK.reviewStatus === 'draft' ? <Text style={{ color: C.warn, marginTop: 8, fontSize: 15 }}>Draft: {PACK.reviewNote}</Text> : null}
        {status ? <Text style={{ color: C.info, marginTop: 8, fontSize: 15 }}>{status}</Text> : null}
        {lastCheck ? <Dim>Last checked {new Date(lastCheck).toLocaleString()}</Dim> : null}
        <Button title={checking ? 'Checking…' : 'Check for rule updates'} kind="ghost" onPress={() => checkForPackUpdate(true)} disabled={checking} />
      </Card>

      <Card>
        <H>Scoring & privacy FAQ</H>
        <Dim>What Class and Confidence mean, how to get a better score read from a photo, how group scoreboards rank, and what stays on your phone.</Dim>
        <ScoreHelpLink label="Read the FAQ" />
      </Card>

      <Card>
        <H>Coverage</H>
        <Text style={{ color: C.text, fontSize: 16, lineHeight: 24 }}>
          {summary.counties} counties with whitetail rules{summary.noSeason ? `, ${summary.noSeason} with no whitetail season` : ''}. {summary.ar} counties have antler restrictions.
        </Text>
        {summary.split.length ? <Dim style={{ marginTop: 6 }}>Split counties (you pick the area): {summary.split.join(', ')}.</Dim> : null}
        {summary.antlerlessUnclear ? (
          <Dim style={{ marginTop: 6 }}>
            In {summary.antlerlessUnclear} of {summary.units} areas the county page does not spell out when antlerless deer may be taken by hunting license tag. There the app answers "Can't confirm" for antlerless deer outside Special Late.
          </Dim>
        ) : null}
        <Button title="TPWD county listings" kind="ghost" onPress={() => open(PACK.officialHome)} />
      </Card>

      <Card>
        <H>Statewide season dates</H>
        {Object.values(sw.seasons).map((s) => (
          <View key={s.label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 10 }}>
            <Text style={{ color: C.text, fontSize: 15, flex: 1 }}>{s.label}</Text>
            <Text style={{ color: C.dim, fontSize: 15 }}>{fmtRange(s)}</Text>
          </View>
        ))}
        <Dim style={{ marginTop: 6 }}>Annual limit: {sw.annualLimit} white-tailed deer, no more than {sw.annualBuckLimit} bucks (not on MLDP properties). County limits may be lower.</Dim>
      </Card>

      <Card>
        <H>Definitions</H>
        {Object.entries(sw.definitions).map(([k, v]) => (<View key={k}><Label>{k === 'legalBuckAR' ? 'Legal buck (antler-restricted counties)' : k === 'spreadTip' ? 'Spread tip' : k}</Label><Dim>{v}</Dim></View>))}
      </Card>

      <Card>
        <H>Sources</H>
        {sw.sources.map((s) => (
          <Pressable key={s.url} onPress={() => open(s.url)} style={{ paddingVertical: 8 }}>
            <Text style={{ color: C.info, fontSize: 15, textDecorationLine: 'underline' }}>{s.title}</Text>
            <Dim>Checked {fmtDate(s.retrieved)}</Dim>
          </Pressable>
        ))}
        <Dim style={{ marginTop: 6 }}>County rules are read automatically from each TPWD county page. Every update is checked by a person before it reaches phones.</Dim>
      </Card>

      <Card>
        <H>How to read a result</H>
        <Dim>Green "No conflict found" means the rule pack shows nothing against the choices you entered. It is not a legal ruling.</Dim>
        <Dim style={{ marginTop: 6 }}>Red means at least one rule in the pack conflicts. Amber means the pack can't decide from what you entered. Gray means the county isn't loaded.</Dim>
        <Dim style={{ marginTop: 6 }}>The app does not check restricted areas, private-land permission, public-hunting-land rules, CWD zones, MLDP permits, or licenses and tags beyond the Archery Endorsement.</Dim>
      </Card>
      <Disclaimer />
    </ScrollView>
  );
}
