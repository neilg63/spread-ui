<script setup lang="ts">
/**
 * The privacy policy. What it says follows spreadsheet-api's behaviour and the limits of
 * its guest and registered plans (data/schema.sql there): when those change, change this.
 * Who runs the site and how to reach them come from the build's environment.
 */
const operator = (import.meta.env.VITE_SITE_OPERATOR as string | undefined)?.trim() || ''
const contact = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim() || ''
const UPDATED = '27 November 2026'
</script>

<template>
  <section class="view-page view-privacy">
    <article class="privacy-policy box content">
      <p class="privacy-updated">Last updated {{ UPDATED }}</p>
      <p>
        This site turns spreadsheets into JSON data that can be read from a web address.
        <template v-if="operator">It is run by {{ operator }}.</template>
        This page says what the site keeps about you and your files, for how long, and who can see it.
      </p>

      <h2>In short</h2>
      <ul>
        <li>You can use the site without an account. Files and data from visitors without an account are deleted within a day.</li>
        <li>Data you publish can be read by anyone who has its address. Do not upload anything confidential.</li>
        <li>There is no advertising, no tracking between sites and no analytics service. Nothing is sold or passed on.</li>
      </ul>

      <h2>The files you upload</h2>
      <p>
        An uploaded spreadsheet is stored on the server so that it can be previewed and converted. The file itself is deleted
        30 minutes after upload if you have no account, and after a day if you are signed in.
      </p>
      <p>
        The rows read from it, and the settings you chose for it, are kept for a day without an account and for 90 days with one.
        After that they are deleted automatically.
      </p>
      <p>
        Published rows are <strong>unlisted, not private</strong>: the address contains a long random identifier and is not
        listed anywhere, but anyone who has the address can read or export the data.
      </p>

      <h2>Visitors without an account</h2>
      <p>
        To keep your uploads together and to limit how much one visitor can use, the server recognises you by a code worked out
        from your network address and your browser's description of itself. The code cannot be turned back into either. It is
        forgotten a day after your last visit.
      </p>
      <p>Your network address is also recorded beside each upload, only to enforce the hourly limits, and goes when the upload does.</p>

      <h2>Accounts</h2>
      <p>
        Signing in is through GitHub or Google. The site never sees your password. From the service you choose it receives and
        keeps your account's identifier there, your name, your email address if it is verified, the address of your profile
        picture, and your language setting where one is given. It asks for nothing else and cannot act on your account.
      </p>
      <p>
        Each sign-in is remembered with the network address and browser it came from, so that it can be ended. Anything you
        uploaded before signing in moves into your account.
      </p>

      <h2>Cookies and browser storage</h2>
      <ul>
        <li>
          <strong>One cookie</strong>, set only when you sign in, keeps you signed in for up to 30 days. Scripts cannot read it,
          and it is removed when you sign out.
        </li>
        <li>
          <strong>Your browser's local storage</strong> holds your preferences and a note of the file you are working on, so that
          reloading the page does not lose it. This stays in your browser and is not sent anywhere. Clearing the site's data removes it.
        </li>
      </ul>
      <p>No consent banner is shown because nothing here is used for anything but running the site.</p>

      <h2>Server records</h2>
      <p>
        Like most web servers, this one keeps a log of requests: the time, the address requested and the network address it came
        from. The log is used to find faults and abuse, and is not combined with anything else.
      </p>

      <h2>Who else is involved</h2>
      <p>
        The site and its data are on one server. GitHub or Google learn that you signed in to this site if you use them to do so;
        their own privacy policies cover what they do with that. No other service receives anything about you.
      </p>

      <h2>Your choices</h2>
      <p>
        You can ask for a copy of what is held about you, or for your account and everything uploaded under it to be deleted.
        <template v-if="contact">Write to <a :href="`mailto:${contact}`">{{ contact }}</a>.</template>
        <template v-else>Use the contact details given for this site.</template>
        Without an account there is nothing to ask for: it is all deleted within a day.
      </p>

      <h2>Changes</h2>
      <p>If this policy changes, the new version appears here with a new date.</p>
    </article>
  </section>
</template>
