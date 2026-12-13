import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';

const args = process.argv.slice(2);
const read = (name: string) => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1]; };
const email = z.string().email().parse(read('--email')).toLowerCase();
const role = z.enum(['PARENT', 'SPECIALIST', 'ADMIN']).parse(read('--role'));
if (!args.includes('--confirm-local-role-change')) throw new Error('EXPLICIT_LOCAL_ROLE_CHANGE_CONFIRMATION_REQUIRED');
const database = new PrismaClient();
try {
  const user = await database.user.findUnique({ where: { email } });
  if (!user) throw new Error('REGISTER_ACCOUNT_FIRST');
  if (role !== 'SPECIALIST' && await database.specialistAssignment.count({ where: { specialistId: user.id, active: true } })) throw new Error('REMOVE_ACTIVE_ASSIGNMENTS_FIRST');
  if (role !== 'PARENT' && await database.childProfile.count({ where: { guardianId: user.id, deletedAt: null } })) throw new Error('USE_A_SEPARATE_SPECIALIST_ACCOUNT');
  await database.user.update({ where: { id: user.id }, data: { role } });
  console.log('Local account role updated. No public privilege escalation route exists.');
} finally { await database.$disconnect(); }
