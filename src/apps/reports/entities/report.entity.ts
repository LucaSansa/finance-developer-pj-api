import { MonthlyClosing } from 'src/apps/monthly-closing/entities/monthly-closing.entity';
import { User } from 'src/apps/user/entities/user.entity';
import { BaseEntity } from 'src/common/entities/base.entity';
import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';

export type ReportFormat = 'pdf' | 'csv';
export type ReportStatus = 'queued' | 'processing' | 'completed' | 'failed';

@Entity()
export class ReportJob extends BaseEntity<ReportJob> {
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'userId' })
  user: User;

  @Column({ type: 'uuid' })
  closingId: string;

  @ManyToOne(() => MonthlyClosing, { onDelete: 'CASCADE', nullable: false })
  @JoinColumn({ name: 'closingId' })
  closing: MonthlyClosing;

  @Column({ type: 'varchar', length: 3 })
  format: ReportFormat;

  @Column({ type: 'varchar', length: 16, default: 'queued' })
  status: ReportStatus;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'timestamptz' })
  nextPublishAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastPublishedAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  storageKey: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  dataReadAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;
}
