Maasin Dental Spa booking notifications

Deploy from this folder with the Firebase CLI using a billing-enabled spa-booking-a4fb7 project. Confirm the database region and exactly one active Google adminDoctor in users before deployment. Keep _doctorMail inaccessible to clients. Use a clinic-approved Gmail sender. Never commit passwords or local environment files.

    npm install --prefix functions
    firebase functions:secrets:set CLINIC_APP_PASSWORD --project spa-booking-a4fb7
    firebase deploy --only functions:maasinmail --project spa-booking-a4fb7

Enter the sender's Google app password at the secret prompt and the sender address at the CLINIC_GMAIL prompt. Verify with a synthetic pending appointment, then verify status edits do not send another message. Existing appointments are not backfilled. Monitor function errors for unresolved doctor or transport failures. Retries skip recorded deliveries but simultaneous events or a crash after SMTP acceptance can duplicate mail.
