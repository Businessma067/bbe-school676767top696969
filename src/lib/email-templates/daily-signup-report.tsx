import React from 'react'
import { Body, Container, Head, Heading, Html, Preview, Section, Text } from '@react-email/components'
import type { TemplateEntry } from './registry'

interface Signup {
  name?: string
  email?: string
  phone?: string
  country?: string
  signedUpAt?: string
}

interface Props {
  date?: string
  signups?: Signup[]
  periodStart?: string
  periodEnd?: string
}

const DailySignupReport = ({ date = 'today', signups = [], periodStart, periodEnd }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>{`${signups.length} new signup${signups.length === 1 ? '' : 's'} on BBE School`}</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>BBE</Text>
        <Heading style={h1}>Daily signup report</Heading>
        <Text style={muted}>
          {periodStart && periodEnd
            ? `${signups.length} new account${signups.length === 1 ? '' : 's'} from ${periodStart} through ${periodEnd}.`
            : `${signups.length} new account${signups.length === 1 ? '' : 's'} in the 24 hours before ${date} (UTC).`}
        </Text>
        {signups.length === 0 ? (
          <Text style={row}>No one signed up in this period.</Text>
        ) : (
          signups.map((s, i) => (
            <Section key={i} style={card}>
              <Text style={name}>{s.name || 'No name given'}</Text>
              <Text style={row}>Phone: {s.phone || '—'}</Text>
              <Text style={row}>Email: {s.email || '—'}</Text>
              <Text style={row}>Country: {s.country || '—'}</Text>
              <Text style={row}>Signed up: {s.signedUpAt || '—'}</Text>
            </Section>
          ))
        )}
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: DailySignupReport,
  subject: (d: Record<string, any>) =>
    `BBE School: ${Array.isArray(d.signups) ? d.signups.length : 0} new signups (${d.date ?? 'daily report'})`,
  displayName: 'Daily signup report',
  to: 'info@bbe-school.com',
  previewData: {
    date: '2026-12-11',
    signups: [{ name: 'Jane Doe', email: 'jane@example.com', phone: '+43 660 1234567', country: 'AT', signedUpAt: '2026-12-10 18:27 UTC' }],
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: 'Arial, sans-serif' }
const container = { padding: '24px 28px', maxWidth: '600px' }
const brand = { display: 'inline-block', backgroundColor: '#000000', color: '#ffffff', fontWeight: 700, padding: '4px 10px', borderRadius: '4px', margin: 0 }
const h1 = { fontSize: '22px', color: '#161616', margin: '18px 0 6px' }
const muted = { fontSize: '14px', color: '#5a584f', margin: '0 0 18px' }
const card = { border: '1px solid #d8d6ce', borderRadius: '8px', padding: '10px 14px', marginBottom: '10px' }
const name = { fontSize: '16px', fontWeight: 700, color: '#161616', margin: '0 0 4px' }
const row = { fontSize: '14px', color: '#161616', margin: '2px 0' }
