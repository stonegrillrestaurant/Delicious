const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { defineSecret, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const mail = require('nodemailer');
initializeApp();
const sender = defineString('CLINIC_GMAIL');
const password = defineSecret('CLINIC_APP_PASSWORD');
const db = getFirestore();

exports.notifyMaasinDoctor = onDocumentCreated({
  document: 'appointments/{id}', region: 'asia-southeast1',
  secrets: [password], retry: true, maxInstances: 2
}, async event => {
  const booking = event.data;
  if (!booking || booking.get('status') !== 'pending') return;
  const receipt = db.collection('_doctorMail').doc(booking.id);
  if ((await receipt.get()).exists) return;
  const current = await booking.ref.get();
  if (!current.exists || current.get('status') !== 'pending') return;
  const doctors = await db.collection('users').where('role','==','adminDoctor').limit(2).get();
  if (doctors.size !== 1) throw Error('Expected exactly one adminDoctor');
  const doctor = await getAuth().getUser(doctors.docs[0].id);
  if (doctor.disabled || !doctor.emailVerified || !doctor.email ||
      !doctor.providerData.some(p => p.providerId === 'google.com' && p.email === doctor.email))
    throw Error('A verified active Google doctor account is required');
  const field = key => String(current.get(key) ?? '').replace(/[\r\n\t]/g,' ').slice(0,100);
  const transport = mail.createTransport({service:'gmail',
    auth:{user:sender.value(),pass:password.value()}});
  await transport.sendMail({
    from:sender.value(), to:doctor.email,
    subject:'Maasin Dental Spa | New appointment request',
    text:[
      'Pending confirmation (Philippine time)',
      'Date: '+field('date'), 'Time: '+field('time'),
      'Patient: '+field('patientName'), 'Mobile: '+field('patientPhone'),
      'Service: '+field('service'), '',
      'Review in the clinic dashboard:',
      'https://stonegrillresto.net/maasin-dental-spa/'
    ].join('\n')
  });
  await receipt.set({sentAt:new Date()});
});
