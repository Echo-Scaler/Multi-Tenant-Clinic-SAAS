import { AppointmentStatus, InvoiceStatus, PlanTier, PrismaClient, Role } from '@prisma/client';
import crypto from 'node:crypto';

const prisma = new PrismaClient();

function simpleSeedHash(password: string): string {
  // Deterministic SHA-256 fallback for seed script; Step 04 upgrades auth to Argon2id
  return `sha256:${crypto.createHash('sha256').update(password).digest('hex')}`;
}

export async function seedDatabase(): Promise<void> {
  const demoPasswordHash = simpleSeedHash('DemoClinic!2026');

  const sunrise = await prisma.tenant.upsert({
    where: { slug: 'sunrise-dental' },
    update: {},
    create: {
      name: 'Sunrise Dental Clinic',
      slug: 'sunrise-dental',
      plan: PlanTier.FREE,
      appointmentQuota: 25,
    },
  });

  const metro = await prisma.tenant.upsert({
    where: { slug: 'metro-heart' },
    update: {},
    create: {
      name: 'Metro Heart Specialist',
      slug: 'metro-heart',
      plan: PlanTier.PRO,
      appointmentQuota: 25,
    },
  });

  const ownerSunrise = await prisma.user.upsert({
    where: { email: 'owner@sunrisedental.demo' },
    update: {},
    create: {
      email: 'owner@sunrisedental.demo',
      fullName: 'Dr. Aye Chan (Sunrise Owner)',
      passwordHash: demoPasswordHash,
    },
  });

  const staffSunrise = await prisma.user.upsert({
    where: { email: 'staff@sunrisedental.demo' },
    update: {},
    create: {
      email: 'staff@sunrisedental.demo',
      fullName: 'May Thu (Sunrise Staff)',
      passwordHash: demoPasswordHash,
    },
  });

  const viewerSunrise = await prisma.user.upsert({
    where: { email: 'viewer@sunrisedental.demo' },
    update: {},
    create: {
      email: 'viewer@sunrisedental.demo',
      fullName: 'Kyaw Min (Sunrise Auditor)',
      passwordHash: demoPasswordHash,
    },
  });

  const ownerMetro = await prisma.user.upsert({
    where: { email: 'owner@metroheart.demo' },
    update: {},
    create: {
      email: 'owner@metroheart.demo',
      fullName: 'Dr. Thura Zaw (Metro Owner)',
      passwordHash: demoPasswordHash,
    },
  });

  const memberships: Array<{ tenantId: string; userId: string; role: Role }> = [
    { tenantId: sunrise.id, userId: ownerSunrise.id, role: Role.OWNER },
    { tenantId: sunrise.id, userId: staffSunrise.id, role: Role.STAFF },
    { tenantId: sunrise.id, userId: viewerSunrise.id, role: Role.VIEWER },
    // Multi-clinic membership for Sunrise Owner so Organization Switcher works immediately
    { tenantId: metro.id, userId: ownerSunrise.id, role: Role.VIEWER },
    { tenantId: metro.id, userId: ownerMetro.id, role: Role.OWNER },
  ];

  for (const m of memberships) {
    await prisma.tenantMember.upsert({
      where: { tenantId_userId: { tenantId: m.tenantId, userId: m.userId } },
      update: { role: m.role },
      create: m,
    });
  }

  const existingSunrisePatients = await prisma.patient.count({ where: { tenantId: sunrise.id } });
  if (existingSunrisePatients === 0) {
    const p1 = await prisma.patient.create({
      data: {
        tenantId: sunrise.id,
        fullName: 'Hla Hla Win',
        phone: '+95-9-555-0101',
        email: 'hlahla@example.com',
      },
    });
    const p2 = await prisma.patient.create({
      data: {
        tenantId: sunrise.id,
        fullName: 'Min Khant',
        phone: '+95-9-555-0102',
        email: 'minkhant@example.com',
      },
    });

    // Seed 24 appointments so Sunrise Dental is 1 booking away from the 25 FREE quota
    const now = Date.now();
    for (let i = 1; i <= 24; i += 1) {
      await prisma.appointment.create({
        data: {
          tenantId: sunrise.id,
          patientId: i % 2 === 0 ? p1.id : p2.id,
          providerName: 'Dr. Aye Chan',
          reason: i === 24 ? 'Root Canal Consultation' : `Dental Checkup #${i}`,
          scheduledAt: new Date(now + i * 3600_000),
          status: i <= 18 ? AppointmentStatus.COMPLETED : AppointmentStatus.SCHEDULED,
        },
      });
    }

    await prisma.invoice.createMany({
      data: [
        {
          tenantId: sunrise.id,
          patientId: p1.id,
          invoiceNumber: 'INV-SD-1001',
          amountCents: 12000,
          taxCents: 600,
          totalCents: 12600,
          status: InvoiceStatus.PAID,
          issuedAt: new Date(now - 86400_000),
          paidAt: new Date(now - 43200_000),
        },
        {
          tenantId: sunrise.id,
          patientId: p2.id,
          invoiceNumber: 'INV-SD-1002',
          amountCents: 8500,
          taxCents: 425,
          totalCents: 8925,
          status: InvoiceStatus.ISSUED,
          issuedAt: new Date(now - 7200_000),
        },
      ],
    });
  }

  const existingMetroPatients = await prisma.patient.count({ where: { tenantId: metro.id } });
  if (existingMetroPatients === 0) {
    const mp1 = await prisma.patient.create({
      data: {
        tenantId: metro.id,
        fullName: 'U Ba Maung',
        phone: '+95-9-777-0201',
        email: 'bamaung@example.com',
      },
    });
    await prisma.appointment.create({
      data: {
        tenantId: metro.id,
        patientId: mp1.id,
        providerName: 'Dr. Thura Zaw',
        reason: 'Echocardiogram Follow-up',
        scheduledAt: new Date(Date.now() + 7200_000),
        status: AppointmentStatus.SCHEDULED,
      },
    });
    await prisma.invoice.create({
      data: {
        tenantId: metro.id,
        patientId: mp1.id,
        invoiceNumber: 'INV-MH-2001',
        amountCents: 45000,
        taxCents: 2250,
        totalCents: 47250,
        status: InvoiceStatus.PAID,
        issuedAt: new Date(),
        paidAt: new Date(),
      },
    });
  }
}

if (require.main === module) {
  seedDatabase()
    .then(async () => {
      await prisma.$disconnect();
      console.log('Seed completed successfully');
    })
    .catch(async (err) => {
      console.error('Seed failed:', err);
      await prisma.$disconnect();
      process.exit(1);
    });
}
