import {
  AppointmentStatus,
  CareType,
  InvoiceStatus,
  PaymentMethod,
  PlanTier,
  PrismaClient,
  Role,
} from '@prisma/client';
import crypto from 'node:crypto';

const prisma = new PrismaClient();

function simpleSeedHash(password: string): string {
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
      currency: 'USD',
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
      currency: 'USD',
    },
  });

  const sakura = await prisma.tenant.upsert({
    where: { slug: 'sakura-tokyo' },
    update: {
      currency: 'JPY',
      qualifiedInvoiceNumber: 'T1234567890123',
      timezone: 'Asia/Tokyo',
    },
    create: {
      name: 'さくら東京クリニック',
      slug: 'sakura-tokyo',
      plan: PlanTier.PRO,
      appointmentQuota: 25,
      currency: 'JPY',
      qualifiedInvoiceNumber: 'T1234567890123',
      timezone: 'Asia/Tokyo',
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

  const ownerSakura = await prisma.user.upsert({
    where: { email: 'owner@sakuratokyo.demo' },
    update: {},
    create: {
      email: 'owner@sakuratokyo.demo',
      fullName: '佐藤 健一 (さくら東京クリニック 院長)',
      passwordHash: demoPasswordHash,
    },
  });

  const memberships: Array<{ tenantId: string; userId: string; role: Role }> = [
    { tenantId: sunrise.id, userId: ownerSunrise.id, role: Role.OWNER },
    { tenantId: sunrise.id, userId: staffSunrise.id, role: Role.STAFF },
    { tenantId: sunrise.id, userId: viewerSunrise.id, role: Role.VIEWER },
    { tenantId: metro.id, userId: ownerSunrise.id, role: Role.VIEWER },
    { tenantId: metro.id, userId: ownerMetro.id, role: Role.OWNER },
    { tenantId: sakura.id, userId: ownerSakura.id, role: Role.OWNER },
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
        patientCode: 'P-0001',
        fullName: 'Hla Hla Win',
        phone: '+95-9-555-0101',
        email: 'hlahla@example.com',
      },
    });
    const p2 = await prisma.patient.create({
      data: {
        tenantId: sunrise.id,
        patientCode: 'P-0002',
        fullName: 'Min Khant',
        phone: '+95-9-555-0102',
        email: 'minkhant@example.com',
      },
    });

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
          currency: 'USD',
          status: InvoiceStatus.PAID,
          paymentMethod: PaymentMethod.CREDIT_CARD,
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
          currency: 'USD',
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
        patientCode: 'P-0001',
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
        currency: 'USD',
        status: InvoiceStatus.PAID,
        paymentMethod: PaymentMethod.STRIPE_ONLINE,
        issuedAt: new Date(),
        paidAt: new Date(),
      },
    });
  }

  const existingSakuraPatients = await prisma.patient.count({ where: { tenantId: sakura.id } });
  if (existingSakuraPatients === 0) {
    const jp1 = await prisma.patient.create({
      data: {
        tenantId: sakura.id,
        patientCode: 'P-0001',
        fullName: '山田 太郎',
        furigana: 'ヤマダ タロウ',
        phone: '090-1234-5678',
        email: 'yamada.taro@example.jp',
        insurerNumber: '06130012',
        copayRatePercent: 30,
        postalCode: '100-0001',
        address: '東京都千代田区千代田1-1',
      },
    });
    const jp2 = await prisma.patient.create({
      data: {
        tenantId: sakura.id,
        patientCode: 'P-0002',
        fullName: '佐藤 花子',
        furigana: 'サトウ ハナコ',
        phone: '080-9876-5432',
        email: 'sato.hanako@example.jp',
        insurerNumber: '13819005',
        copayRatePercent: 20,
        postalCode: '150-0001',
        address: '東京都渋谷区神宮前2-3-4',
      },
    });

    const apptIns = await prisma.appointment.create({
      data: {
        tenantId: sakura.id,
        patientId: jp1.id,
        providerName: '佐藤 健一 医師',
        roomName: '診察室1',
        reason: '内科初診・血液検査 (保険診療)',
        scheduledAt: new Date(Date.now() + 3600_000),
        durationMinutes: 30,
        status: AppointmentStatus.SCHEDULED,
      },
    });

    const apptSelf = await prisma.appointment.create({
      data: {
        tenantId: sakura.id,
        patientId: jp2.id,
        providerName: '鈴木 美咲 医師',
        roomName: '診察室2',
        reason: 'ホワイトニング・自由診療カウンセリング',
        scheduledAt: new Date(Date.now() + 5400_000),
        durationMinutes: 30,
        status: AppointmentStatus.CHECKED_IN,
      },
    });

    await prisma.invoice.createMany({
      data: [
        {
          tenantId: sakura.id,
          patientId: jp1.id,
          appointmentId: apptIns.id,
          invoiceNumber: 'INV-SA-3001',
          careType: CareType.INSURANCE,
          grossAmount: 10000,
          copayRatePercent: 30,
          taxRatePercent: 0,
          amountCents: 3000,
          taxCents: 0,
          totalCents: 3000,
          currency: 'JPY',
          paymentMethod: PaymentMethod.CASH,
          status: InvoiceStatus.PAID,
          issuedAt: new Date(),
          paidAt: new Date(),
        },
        {
          tenantId: sakura.id,
          patientId: jp2.id,
          appointmentId: apptSelf.id,
          invoiceNumber: 'INV-SA-3002',
          careType: CareType.SELF_PAY,
          grossAmount: 15000,
          copayRatePercent: 100,
          taxRatePercent: 10,
          amountCents: 15000,
          taxCents: 1500,
          totalCents: 16500,
          currency: 'JPY',
          status: InvoiceStatus.ISSUED,
          issuedAt: new Date(),
        },
      ],
    });
  }
}

export async function runSeedCli(): Promise<void> {
  try {
    await seedDatabase();
    await prisma.$disconnect();
    console.log('Seed completed successfully');
  } catch (err) {
    console.error('Seed failed:', err);
    await prisma.$disconnect();
    process.exit(1);
  }
}

if (require.main === module) {
  void runSeedCli();
}
