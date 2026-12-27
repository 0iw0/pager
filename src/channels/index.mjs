// Every way to reach the user. To add one, write a module with this shape and list it here;
// the settings page and delivery pick it up from the list.
//
//   id, name, hint, steps    shown on the settings page
//   fields                   [{ key, label, hint, secret?, suggest? }]
//   check(config)            an error message, or null when the config is usable
//   send(config, item)       delivers and returns an id
//   remove(config, id)       true when the message is gone, false to retry later
//   alarm                    true when it can wake someone; it is then sent repeatedly when urgent
//   acknowledged(config, item)   alarms only: has the user responded on the device?
//   selfRepeating            alarms only: the service repeats it, so `acknowledged` is not needed
//   silence(config)          selfRepeating only: stops every alarm at the service
import { discord } from './discord.mjs';
import { ntfy } from './ntfy.mjs';
import { pushover } from './pushover.mjs';

export const CHANNELS = [discord, pushover, ntfy];
