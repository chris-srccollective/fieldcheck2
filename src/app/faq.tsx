// FAQ in plain hunter language: what Class and Confidence mean, how to get a
// better read, and what stays private. Reached from "How scoring works" links
// near scores and from the Rules tab; not a tab of its own.
import React from 'react';
import { ScrollView, Text } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Dim, Disclaimer, H } from '../ui/components';
import { C } from '../ui/theme';

const QA: [string, string][] = [
  [
    'What is Brushline Class?',
    'Gross inches of antler: inside spread plus each side (main beam, tine lengths, and mass). Class 120 means about 60 inches of antler a side. Bigger number, bigger rack — a spike might read near 50, a solid 8-point around 110–120, a real stud 150-plus.',
  ],
  [
    'What is the Confidence %?',
    'How much to trust the Class number from this photo. A clear, head-on shot with the ears up reads high. A turned head, ears down, brush, or blur reads low. A tape measurement beats any photo, so measured entries carry the highest confidence.',
  ],
  [
    'Why is there a range, like 108–116?',
    'A photo can’t measure a rack to the inch, so we show the honest window around the estimate. High confidence means a tight window; low confidence means a wide one. If two bucks’ ranges overlap, they’re basically tied until you get a better look.',
  ],
  [
    'How do I get a better score read?',
    'Head-on, ears up, whole rack in the frame, good light, and as close as you can get. On trail cams, a camera set square to the trail or feeder catches more head-on shots. You can also drag the Analyze dots if the app placed one wrong — the numbers update as you move them.',
  ],
  [
    'Photo estimate or tape measurement — what’s the difference?',
    'A photo score is an educated guess from points and spread. A tape score starts from a real spread measurement you enter in your harvest log, so it’s firmer — but beam, tine, and mass inches are still estimated from the point count either way. Neither one is an official measurement.',
  ],
  [
    'What counts as a point?',
    'A point is a tine at least 1 inch long, and the tip of the main beam counts too. So a 4x4 is 8 points. Brow tines count. Little bumps under an inch don’t.',
  ],
  [
    'How do group scoreboards rank?',
    'By Class Score, best entry per hunter — one hot lease can’t fill the whole board. Confidence rides along on every entry, so a shaky 135 at 55% confidence doesn’t hide next to a solid 128 at 92%. Tournament organizers can require approval before an entry counts.',
  ],
  [
    'Is my lease location shared?',
    'No. Your saved lease pins are stored on your phone, not uploaded or shared with other hunters. To show conditions at a lease, the app sends that pin’s coordinates to the weather service (Open-Meteo) and gets the forecast back — that’s the one time coordinates leave your phone, and it’s just to fetch weather. When you search an address to place a pin, only the text you typed goes to the map lookup. A group entry shares only the photo and score details you tap Share on, and the county name is optional and off unless you turn it on. Exact locations are never shared with other users.',
  ],
  [
    'Why did my old scores change?',
    'Scores used to be a 0–100 grade. Now Class is gross inches, the way hunters already talk about racks, with Confidence split out as its own number. Old group entries were converted to the new scale so they still rank fairly.',
  ],
];

export default function FaqScreen() {
  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 40 }}>
      <Card>
        <H>How scoring works</H>
        <Dim>
          Every buck gets two numbers: a Class Score for how big the rack is, and a
          Confidence Score for how much to trust that read. Here’s the plain version.
        </Dim>
      </Card>
      {QA.map(([q, a]) => (
        <Card key={q}>
          <Text style={{ color: C.text, fontSize: 17, fontWeight: '800' }}>{q}</Text>
          <Text style={{ color: C.dim, fontSize: 15, lineHeight: 21, marginTop: 6 }}>{a}</Text>
        </Card>
      ))}
      <Button title="Back" kind="ghost" onPress={() => router.back()} />
      <Disclaimer />
    </ScrollView>
  );
}
