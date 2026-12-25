-- CreateEnum
CREATE TYPE "CareType" AS ENUM ('INSURANCE', 'SELF_PAY');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CREDIT_CARD', 'PAYPAY', 'STRIPE_ONLINE');

-- CreateEnum
CREATE TYPE "ReminderChannel" AS ENUM ('LINE', 'EMAIL');

-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "AppointmentStatus" ADD VALUE 'IN_CONSULTATION';
ALTER TYPE "AppointmentStatus" ADD VALUE 'AWAITING_PAYMENT';
ALTER TYPE "AppointmentStatus" ADD VALUE 'NO_SHOW';

-- AlterTable
ALTER TABLE "Appointment" ADD COLUMN     "durationMinutes" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "roomName" TEXT NOT NULL DEFAULT '診察室1';

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "careType" "CareType" NOT NULL DEFAULT 'SELF_PAY',
ADD COLUMN     "copayRatePercent" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "grossAmount" INTEGER,
ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "taxRatePercent" INTEGER NOT NULL DEFAULT 10;

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN     "address" TEXT,
ADD COLUMN     "copayRatePercent" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "furigana" TEXT,
ADD COLUMN     "insurerNumber" TEXT,
ADD COLUMN     "patientCode" TEXT,
ADD COLUMN     "postalCode" TEXT;

-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN     "qualifiedInvoiceNumber" TEXT,
ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'Asia/Tokyo';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totpSecretEncrypted" TEXT;

-- CreateTable
CREATE TABLE "ReminderJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "appointmentId" TEXT NOT NULL,
    "channel" "ReminderChannel" NOT NULL DEFAULT 'LINE',
    "status" "ReminderStatus" NOT NULL DEFAULT 'PENDING',
    "messagePreview" TEXT NOT NULL,
    "scheduledFor" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReminderJob_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReminderJob_appointmentId_key" ON "ReminderJob"("appointmentId");

-- CreateIndex
CREATE INDEX "ReminderJob_tenantId_status_createdAt_idx" ON "ReminderJob"("tenantId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Appointment_tenantId_providerName_scheduledAt_idx" ON "Appointment"("tenantId", "providerName", "scheduledAt");

-- CreateIndex
CREATE INDEX "Patient_tenantId_furigana_idx" ON "Patient"("tenantId", "furigana");

-- CreateIndex
CREATE UNIQUE INDEX "Patient_tenantId_patientCode_key" ON "Patient"("tenantId", "patientCode");

-- AddForeignKey
ALTER TABLE "ReminderJob" ADD CONSTRAINT "ReminderJob_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReminderJob" ADD CONSTRAINT "ReminderJob_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "Appointment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

