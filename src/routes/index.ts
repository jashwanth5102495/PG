import { Router } from 'express';
import auth from '../modules/auth/auth.routes';
import properties from '../modules/properties/properties.routes';
import floors from '../modules/floors/floors.routes';
import rooms from '../modules/rooms/rooms.routes';
import beds from '../modules/beds/beds.routes';
import tenants from '../modules/tenants/tenants.routes';
import bookings from '../modules/bookings/bookings.routes';
import rent from '../modules/rent/rent.routes';
import payments from '../modules/payments/payments.routes';
import expenses from '../modules/expenses/expenses.routes';
import complaints from '../modules/complaints/complaints.routes';
import staff from '../modules/staff/staff.routes';
import notifications from '../modules/notifications/notifications.routes';
import settings from '../modules/settings/settings.routes';
import dashboard from '../modules/dashboard/dashboard.routes';
import reports from '../modules/reports/reports.routes';
import admin from '../modules/admin/admin.routes';
import whatsapp from '../modules/whatsapp/whatsapp.routes';
import uploads from '../modules/uploads/uploads.routes';

const router = Router();
const v1 = Router();

v1.use('/auth', auth);
v1.use('/properties', properties);
v1.use('/', floors); // floors router defines /properties/:propertyId/floors and /floors/:id
// rooms router defines /floors/:floorId/rooms and /rooms/:id
v1.use('/', rooms);
v1.use('/', beds);
v1.use('/tenants', tenants);
v1.use('/bookings', bookings);
v1.use('/rent', rent);
v1.use('/payments', payments);
v1.use('/expenses', expenses);
v1.use('/complaints', complaints);
v1.use('/staff', staff);
v1.use('/notifications', notifications);
v1.use('/settings', settings);
v1.use('/dashboard', dashboard);
v1.use('/reports', reports);
v1.use('/admin', admin);
v1.use('/admin/whatsapp', whatsapp);
v1.use('/uploads', uploads);

router.use('/api/v1', v1);
export default router;